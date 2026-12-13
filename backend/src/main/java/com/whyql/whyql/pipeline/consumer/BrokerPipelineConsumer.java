package com.whyql.whyql.pipeline.consumer;

import java.net.InetAddress;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.ThreadLocalRandom;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.function.Consumer;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;

import com.whyql.whyql.jobs.event.JobTopics;
import com.whyql.whyql.shared.broker.BrokerAuthException;
import com.whyql.whyql.shared.broker.BrokerClient;
import com.whyql.whyql.shared.broker.BrokerEvent;
import com.whyql.whyql.shared.broker.BrokerEventStream;
import com.whyql.whyql.shared.broker.BrokerException;
import com.whyql.whyql.shared.broker.BrokerProperties;
import com.whyql.whyql.shared.broker.ProcessedEventDeduper;

import jakarta.annotation.PostConstruct;
import jakarta.annotation.PreDestroy;
import tools.jackson.databind.JsonNode;

/**
 * Broker-backed stage pipeline. The four stage consumers keep their existing
 * business logic; this class only supplies delivery.
 *
 * <p>{@code group} mode (default) joins one consumer group per stage and acks
 * only after the handler returns. {@code stream} mode uses SSE for a single
 * subscriber and reconnects from the last processed offset. Consumer-group
 * mode is the safe choice when more than one instance is running.</p>
 */
@Component
@ConditionalOnProperty(name = "whyql.broker.enabled", havingValue = "true")
public class BrokerPipelineConsumer {

  private static final Logger log = LoggerFactory.getLogger(BrokerPipelineConsumer.class);
  private static final int DEDUPE_WINDOW = 10_000;

  private final BrokerClient client;
  private final BrokerProperties properties;
  private final QueryRequestedConsumer queryRequested;
  private final QueryGeneratedConsumer queryGenerated;
  private final QueryExecutedConsumer queryExecuted;
  private final AnalysisRequestedConsumer analysisRequested;

  private final ProcessedEventDeduper deduper = new ProcessedEventDeduper(DEDUPE_WINDOW);
  private final ExecutorService executor = Executors.newVirtualThreadPerTaskExecutor();
  private final List<BrokerEventStream> streams = new CopyOnWriteArrayList<>();
  private final Set<Session> sessions = ConcurrentHashMap.newKeySet();
  private final AtomicBoolean running = new AtomicBoolean();
  private final String consumerId;

  public BrokerPipelineConsumer(BrokerClient client, BrokerProperties properties,
      QueryRequestedConsumer queryRequested,
      QueryGeneratedConsumer queryGenerated,
      QueryExecutedConsumer queryExecuted,
      AnalysisRequestedConsumer analysisRequested) {
    this.client = client;
    this.properties = properties;
    this.queryRequested = queryRequested;
    this.queryGenerated = queryGenerated;
    this.queryExecuted = queryExecuted;
    this.analysisRequested = analysisRequested;
    this.consumerId = consumerId(properties);
  }

  @PostConstruct
  void start() {
    if (!running.compareAndSet(false, true)) {
      return;
    }
    log.info("Starting Rust Event Broker pipeline consumer (mode={}, consumerId={})",
        properties.consumerMode(), consumerId);
    if ("stream".equals(properties.consumerMode())) {
      log.warn("Broker consumer mode=stream expects a single instance; "
          + "use BROKER_CONSUMER_MODE=group when running multiple workers");
    }
    subscribe(JobTopics.QUERY_REQUESTED, "query-requested",
        queryRequested::onQueryRequested);
    subscribe(JobTopics.QUERY_GENERATED, "query-generated",
        queryGenerated::onQueryGenerated);
    subscribe(JobTopics.QUERY_EXECUTED, "query-executed",
        queryExecuted::onQueryExecuted);
    subscribe(JobTopics.ANALYSIS_REQUESTED, "analysis-requested",
        analysisRequested::onAnalysisRequested);
  }

  @PreDestroy
  void stop() {
    running.set(false);
    streams.forEach(BrokerEventStream::close);
    streams.clear();
    sessions.forEach(this::leaveQuietly);
    sessions.clear();
    executor.shutdownNow();
    log.info("Stopped Rust Event Broker pipeline consumer");
  }

  private void subscribe(String logicalTopic, String stage, Consumer<String> handler) {
    // Topic creation is retried inside the group worker (and by the SSE
    // reconnect loop), so a broker that is briefly unreachable does not stop
    // the API from booting. The startup provisioner still fails fast on auth.
    String topic = properties.topic(logicalTopic);
    if ("stream".equals(properties.consumerMode())) {
      startStream(topic, stage, handler);
    } else {
      String group = properties.group(stage);
      executor.submit(() -> runGroupWorker(topic, group, handler));
      log.info("Started broker consumer group {} on {}", group, topic);
    }
  }

  private void startStream(String topic, String stage, Consumer<String> handler) {
    String subscriber = properties.group(stage);
    BrokerEventStream stream = new BrokerEventStream(client, properties, topic,
        subscriber, 0, event -> {
          if (deduper.isProcessed(topic, event.offset())) {
            return;
          }
          handler.accept(payloadOf(event));
          deduper.markProcessed(topic, event.offset());
        });
    streams.add(stream);
    stream.start();
    log.info("Started broker stream {} (subscriber={})", topic, subscriber);
  }

  private void runGroupWorker(String topic, String group, Consumer<String> handler) {
    while (running.get()) {
      Session session = null;
      try {
        client.ensureTopic(topic);
        client.createConsumerGroup(group, topic, properties.ackTimeoutMs());
        String token = client.joinConsumerGroup(group, consumerId);
        session = new Session(group, consumerId, token);
        sessions.add(session);
        log.info("Joined broker consumer group {} on {} as {}", group, topic, consumerId);
        pollLoop(topic, group, session, handler);
      } catch (BrokerAuthException e) {
        if (isConsumerSessionError(e.code())) {
          log.info("Broker consumer session for {} expired; rejoining", group);
        } else {
          log.error("Broker authentication failed for group {} ({}). "
              + "Check BROKER_API_KEY and its permissions.", group, e.getMessage());
          return;
        }
      } catch (BrokerException e) {
        if (e.status() == 403) {
          log.error("Broker permission denied for group {}: {}", group, e.getMessage());
          return;
        }
        log.warn("Broker group {} failed: {}", group, e.getMessage());
      } catch (Exception e) {
        if (!running.get()) {
          return;
        }
        log.warn("Broker group {} failed: {}", group, e.getMessage());
      } finally {
        if (session != null) {
          sessions.remove(session);
          leaveQuietly(session);
        }
      }
      if (running.get()) {
        sleep(backoff());
      }
    }
  }

  private void pollLoop(String topic, String group, Session session,
      Consumer<String> handler) {
    while (running.get()) {
      List<BrokerEvent> events = client.pollConsumerGroup(
          group, session.consumerId(), session.token(), properties.pollMaxEvents());
      if (events.isEmpty()) {
        sleep(properties.pollIntervalMs());
        continue;
      }
      List<Long> offsets = new ArrayList<>(events.size());
      for (BrokerEvent event : events) {
        offsets.add(event.offset());
        if (deduper.isProcessed(topic, event.offset())) {
          continue;
        }
        handler.accept(payloadOf(event));
        deduper.markProcessed(topic, event.offset());
      }
      client.ackConsumerGroup(group, session.consumerId(), session.token(), offsets);
    }
  }

  private static String payloadOf(BrokerEvent event) {
    JsonNode payload = event.payload();
    if (payload == null || !payload.isObject()) {
      throw new BrokerException(0, "invalid_payload",
          "Broker event " + event.eventId() + " has no JSON object payload");
    }
    return payload.toString();
  }

  private void leaveQuietly(Session session) {
    try {
      client.leaveConsumerGroup(session.group(), session.consumerId(), session.token());
    } catch (Exception e) {
      log.debug("Broker leave for group {} was not completed: {}",
          session.group(), e.getMessage());
    }
  }

  private static boolean isConsumerSessionError(String code) {
    return code != null && code.toLowerCase().contains("session");
  }

  private static String consumerId(BrokerProperties properties) {
    if (!properties.consumerId().isBlank()) {
      return properties.consumerId();
    }
    String host;
    try {
      host = InetAddress.getLocalHost().getHostName();
    } catch (Exception e) {
      host = "node";
    }
    String safeHost = host.replaceAll("[^A-Za-z0-9._-]", "-");
    String suffix = UUID.randomUUID().toString().substring(0, 8);
    return "whyql-" + safeHost + "-" + suffix;
  }

  private long backoff() {
    long base = properties.retryBaseDelayMs();
    long jitter = ThreadLocalRandom.current().nextLong(Math.max(1, base / 2));
    return Math.min(base + jitter, 30_000);
  }

  private void sleep(long millis) {
    try {
      Thread.sleep(millis);
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
    }
  }

  private record Session(String group, String consumerId, String token) {
  }
}
