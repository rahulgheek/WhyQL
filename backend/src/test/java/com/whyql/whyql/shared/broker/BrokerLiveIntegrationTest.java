package com.whyql.whyql.shared.broker;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;

import tools.jackson.databind.ObjectMapper;

/**
 * Opt-in live smoke test against the hosted broker. CI has no key and skips
 * this class; run it locally with BROKER_API_KEY set to a key that can create
 * and consume whyql.integration.test.* topics.
 */
@EnabledIfEnvironmentVariable(named = "BROKER_API_KEY", matches = ".+")
@Timeout(30)
class BrokerLiveIntegrationTest {

  private BrokerProperties properties(String consumerId) {
    String baseUrl = System.getenv().getOrDefault(
        "BROKER_URL", "https://rust-event-broker.bot-keep.xyz");
    String apiKey = System.getenv("BROKER_API_KEY");
    return new BrokerProperties(
        true, baseUrl, apiKey, "whyql", "whyql", "group", consumerId,
        300_000, 10, 100, 10_000, 3, 200);
  }

  @Test
  void publishReadAndConsumerGroupRoundTrip() {
    BrokerProperties properties = properties("live-worker");
    BrokerClient client = new BrokerClient(properties, new ObjectMapper());

    String suffix = UUID.randomUUID().toString().substring(0, 8);
    String topic = "whyql.integration.test." + suffix;
    String group = "whyql-integration-" + suffix;
    String consumerId = "live-worker-" + suffix;
    String eventId = "live-" + UUID.randomUUID();

    client.ensureTopic(topic);
    // Creating an existing topic must be accepted as success.
    client.ensureTopic(topic);

    BrokerEvent published = client.publishJson(topic, eventId,
        "{\"probe\":\"whyql\",\"n\":1}", Map.of("source", "live-test"));
    assertEquals(eventId, published.eventId());
    assertEquals("whyql", published.payload().get("probe").asText());

    BrokerClient.EventPage page = client.readEvents(topic, 0, 10);
    assertTrue(page.events().stream().anyMatch(event -> eventId.equals(event.eventId())));

    client.createConsumerGroup(group, topic, properties.ackTimeoutMs());
    String token = client.joinConsumerGroup(group, consumerId);
    try {
      List<BrokerEvent> events = client.pollConsumerGroup(group, consumerId, token, 10);
      assertTrue(events.stream().anyMatch(event -> eventId.equals(event.eventId())));
      client.ackConsumerGroup(group, consumerId, token,
          events.stream().map(BrokerEvent::offset).toList());
    } finally {
      client.leaveConsumerGroup(group, consumerId, token);
    }
  }

  @Test
  void sseStreamDeliversPublishedEvent() throws Exception {
    BrokerProperties properties = properties("live-stream-worker");
    BrokerClient client = new BrokerClient(properties, new ObjectMapper());

    String suffix = UUID.randomUUID().toString().substring(0, 8);
    String topic = "whyql.integration.stream." + suffix;
    String eventId = "live-stream-" + UUID.randomUUID();
    CountDownLatch received = new CountDownLatch(1);
    AtomicReference<BrokerEvent> event = new AtomicReference<>();

    client.ensureTopic(topic);
    try (BrokerEventStream stream = new BrokerEventStream(client, properties, topic,
        "live-subscriber-" + suffix, 0, brokerEvent -> {
          event.set(brokerEvent);
          received.countDown();
        })) {
      stream.start();
      client.publishJson(topic, eventId, "{\"probe\":\"stream\"}",
          Map.of("source", "live-test"));

      assertTrue(received.await(15, TimeUnit.SECONDS),
          "SSE stream did not deliver the event");
      assertEquals(eventId, event.get().eventId());
      assertEquals("stream", event.get().payload().get("probe").asText());
    }
  }

  @Test
  void oneConsumerIdCanJoinMultipleStageGroups() {
    BrokerProperties properties = properties("live-stage-worker");
    BrokerClient client = new BrokerClient(properties, new ObjectMapper());

    String suffix = UUID.randomUUID().toString().substring(0, 8);
    String topicA = "whyql.integration.group-a." + suffix;
    String topicB = "whyql.integration.group-b." + suffix;
    String groupA = "whyql-integration-a-" + suffix;
    String groupB = "whyql-integration-b-" + suffix;
    String consumerId = "live-stage-worker-" + suffix;

    client.ensureTopic(topicA);
    client.ensureTopic(topicB);
    client.createConsumerGroup(groupA, topicA, properties.ackTimeoutMs());
    client.createConsumerGroup(groupB, topicB, properties.ackTimeoutMs());

    String tokenA = client.joinConsumerGroup(groupA, consumerId);
    String tokenB = client.joinConsumerGroup(groupB, consumerId);
    try {
      // Both sessions must remain valid; the app uses one worker id per process
      // across its four stage groups.
      assertTrue(client.pollConsumerGroup(groupA, consumerId, tokenA, 10).isEmpty());
      assertTrue(client.pollConsumerGroup(groupB, consumerId, tokenB, 10).isEmpty());
    } finally {
      client.leaveConsumerGroup(groupA, consumerId, tokenA);
      client.leaveConsumerGroup(groupB, consumerId, tokenB);
    }
  }
}
