package com.whyql.whyql.shared.broker;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ThreadLocalRandom;
import java.util.concurrent.atomic.AtomicBoolean;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import tools.jackson.databind.JsonNode;

/**
 * Single-subscriber SSE consumer. Tracks the last successfully processed
 * offset and reconnects with both {@code from_offset} and {@code Last-Event-ID};
 * a {@code lagged} error frame also reconnects from the last processed offset.
 *
 * <p>Use this mode only when one process should see every event. For multiple
 * workers sharing a topic, {@link BrokerClient}'s consumer-group methods split
 * the work instead.</p>
 */
public final class BrokerEventStream implements AutoCloseable {

  private static final Logger log = LoggerFactory.getLogger(BrokerEventStream.class);

  @FunctionalInterface
  public interface Handler {
    void onEvent(BrokerEvent event) throws Exception;
  }

  private final BrokerClient client;
  private final BrokerProperties properties;
  private final String topic;
  private final String subscriber;
  private final long initialOffset;
  private final Handler handler;
  private final AtomicBoolean running = new AtomicBoolean();
  private final long retryBaseDelayMs;

  private volatile Thread thread;
  private volatile BrokerClient.StreamConnection connection;
  private volatile long lastProcessed;

  public BrokerEventStream(BrokerClient client, BrokerProperties properties,
      String topic, String subscriber, long initialOffset, Handler handler) {
    this.client = client;
    this.properties = properties;
    this.topic = topic;
    this.subscriber = subscriber;
    this.initialOffset = Math.max(0, initialOffset);
    this.handler = handler;
    this.retryBaseDelayMs = properties.retryBaseDelayMs();
    this.lastProcessed = this.initialOffset - 1;
  }

  public void start() {
    if (!running.compareAndSet(false, true)) {
      return;
    }
    thread = Thread.ofVirtual().name("broker-sse-" + topic).start(this::run);
  }

  @Override
  public void close() {
    running.set(false);
    BrokerClient.StreamConnection current = connection;
    if (current != null) {
      try {
        current.close();
      } catch (IOException ignored) {
        // Closing the body is only a wake-up for the reader.
      }
    }
    Thread currentThread = thread;
    if (currentThread != null) {
      currentThread.interrupt();
    }
  }

  private void run() {
    int failures = 0;
    while (running.get()) {
      try (BrokerClient.StreamConnection stream = client.openEventStream(
          topic, lastProcessed + 1, subscriber, lastProcessed >= 0 ? lastProcessed : null)) {
        connection = stream;
        failures = 0;
        read(stream);
      } catch (BrokerAuthException e) {
        log.error("Broker stream authentication failed for {} ({}). "
            + "Check BROKER_API_KEY and topic permissions.", topic, e.getMessage());
        return;
      } catch (BrokerException e) {
        if (e.status() == 403) {
          log.error("Broker stream permission denied for {}: {}", topic, e.getMessage());
          return;
        }
        failures++;
        log.warn("Broker stream for {} failed (attempt {}): {}",
            topic, failures, e.getMessage());
      } catch (Exception e) {
        if (!running.get()) {
          return;
        }
        failures++;
        log.warn("Broker stream for {} failed (attempt {}): {}",
            topic, failures, e.getMessage());
      } finally {
        connection = null;
      }
      if (running.get()) {
        sleep(backoff(failures));
      }
    }
  }

  private void read(BrokerClient.StreamConnection stream) throws Exception {
    try (BufferedReader reader = new BufferedReader(
        new InputStreamReader(stream.body(), StandardCharsets.UTF_8))) {
      String event = null;
      StringBuilder data = new StringBuilder();
      String line;
      while (running.get() && (line = reader.readLine()) != null) {
        if (line.isEmpty()) {
          dispatch(event, data);
          event = null;
          data.setLength(0);
          continue;
        }
        if (line.startsWith(":")) {
          continue;
        }
        int colon = line.indexOf(':');
        String field = colon < 0 ? line : line.substring(0, colon);
        String value = colon < 0 ? "" : line.substring(colon + 1);
        if (value.startsWith(" ")) {
          value = value.substring(1);
        }
        switch (field) {
          case "event" -> event = value;
          case "data" -> {
            if (data.length() > 0) {
              data.append('\n');
            }
            data.append(value);
          }
          default -> {
            // id/retry/comments are not needed; offset is in the event payload.
          }
        }
      }
    }
  }

  private void dispatch(String event, StringBuilder data) throws Exception {
    if (data.length() == 0) {
      return;
    }
    JsonNode node = client.readTree(data.toString());
    if ("error".equals(event)) {
      JsonNode error = node.path("error");
      String code = error.path("code").asText("");
      String message = error.path("message").asText(code);
      if ("lagged".equals(code)) {
        log.warn("Broker stream for {} lagged; reconnecting from offset {}",
            topic, lastProcessed + 1);
      } else {
        log.warn("Broker stream error for {} ({}): {}", topic, code, message);
      }
      return;
    }
    if (event != null && !event.isBlank() && !"event".equals(event)) {
      return;
    }
    BrokerEvent brokerEvent = client.parseEvent(node);
    handler.onEvent(brokerEvent);
    lastProcessed = brokerEvent.offset();
  }

  private long backoff(int failures) {
    int exponent = Math.min(Math.max(failures - 1, 0), 6);
    long base = retryBaseDelayMs * (1L << exponent);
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
}
