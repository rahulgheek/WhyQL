package com.whyql.whyql.jobs.service;

import java.util.Map;

import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;

import com.whyql.whyql.shared.broker.BrokerClient;

/**
 * Broker transport for stage events. The logical topic is namespaced by
 * {@code BROKER_TOPIC_PREFIX}; event ids are stable, so a retry after a lost
 * response cannot create a second event.
 */
@Component
@ConditionalOnProperty(name = "whyql.broker.enabled", havingValue = "true")
public class BrokerJobEventTransport implements JobEventTransport {

  private final BrokerClient client;
  private final BrokerTopicProvisioner provisioner;

  public BrokerJobEventTransport(BrokerClient client, BrokerTopicProvisioner provisioner) {
    this.client = client;
    this.provisioner = provisioner;
  }

  @Override
  public void send(String topic, String eventId, String payload) {
    String brokerTopic = provisioner.ensure(topic);
    client.publishJson(brokerTopic, eventId, payload,
        Map.of("source", "whyql", "stage", topic));
  }
}
