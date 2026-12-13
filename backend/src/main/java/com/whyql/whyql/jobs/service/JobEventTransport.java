package com.whyql.whyql.jobs.service;

/**
 * Transport for stage events. Kafka and the Rust Event Broker both implement
 * this; {@code whyql.broker.enabled} selects exactly one at startup.
 */
public interface JobEventTransport {

  void send(String topic, String eventId, String payload) throws Exception;
}
