package com.whyql.whyql.jobs.service;

import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.kafka.core.KafkaTemplate;
import org.springframework.stereotype.Component;

/** Existing Kafka transport, used when the broker pipeline is disabled. */
@Component
@ConditionalOnProperty(name = "whyql.broker.enabled", havingValue = "false",
    matchIfMissing = true)
public class KafkaJobEventTransport implements JobEventTransport {

  private final KafkaTemplate<String, String> kafkaTemplate;

  public KafkaJobEventTransport(KafkaTemplate<String, String> kafkaTemplate) {
    this.kafkaTemplate = kafkaTemplate;
  }

  @Override
  public void send(String topic, String eventId, String payload) {
    kafkaTemplate.send(topic, eventId, payload);
  }
}
