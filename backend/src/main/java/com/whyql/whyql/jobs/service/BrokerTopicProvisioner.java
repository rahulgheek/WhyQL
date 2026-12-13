package com.whyql.whyql.jobs.service;

import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;

import com.whyql.whyql.jobs.event.JobTopics;
import com.whyql.whyql.shared.broker.BrokerClient;
import com.whyql.whyql.shared.broker.BrokerException;
import com.whyql.whyql.shared.broker.BrokerProperties;

import jakarta.annotation.PostConstruct;

/**
 * Creates the WhyQL topics idempotently. A 401/403 fails startup with a clear
 * message instead of silently queueing jobs that can never be consumed; a
 * transient network/5xx is retried later by the producer and group worker.
 */
@Component
@ConditionalOnProperty(name = "whyql.broker.enabled", havingValue = "true")
public class BrokerTopicProvisioner {

  private static final Logger log = LoggerFactory.getLogger(BrokerTopicProvisioner.class);

  private final BrokerClient client;
  private final BrokerProperties properties;
  private final Set<String> ensured = ConcurrentHashMap.newKeySet();

  public BrokerTopicProvisioner(BrokerClient client, BrokerProperties properties) {
    this.client = client;
    this.properties = properties;
  }

  @PostConstruct
  void provisionAll() {
    for (String logicalTopic : JobTopics.ALL_TOPICS) {
      try {
        ensure(logicalTopic);
      } catch (IllegalStateException authFailure) {
        throw authFailure;
      } catch (RuntimeException transientFailure) {
        log.warn("Broker topic {} not provisioned yet: {}",
            properties.topic(logicalTopic), transientFailure.getMessage());
      }
    }
  }

  /** Returns the broker topic name, creating it once per process. */
  public String ensure(String logicalTopic) {
    String brokerTopic = properties.topic(logicalTopic);
    if (ensured.contains(brokerTopic)) {
      return brokerTopic;
    }
    try {
      client.ensureTopic(brokerTopic);
      ensured.add(brokerTopic);
      return brokerTopic;
    } catch (BrokerException e) {
      if (e.authenticationFailure()) {
        throw new IllegalStateException(
            "Broker rejected BROKER_API_KEY or the key lacks access to topic "
                + brokerTopic + " (" + e.code() + "). Check BROKER_API_KEY and its permissions.",
            e);
      }
      throw e;
    }
  }
}
