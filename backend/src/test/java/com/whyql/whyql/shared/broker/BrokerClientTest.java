package com.whyql.whyql.shared.broker;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.io.IOException;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;

import tools.jackson.databind.ObjectMapper;

/**
 * Exercises auth injection, payload mapping, retry policy and response parsing
 * against a local JDK HttpServer. No live broker or secret is needed.
 */
class BrokerClientTest {

  private HttpServer server;
  private ExecutorService executor;
  private String baseUrl;
  private BrokerClient client;

  @BeforeEach
  void setUp() throws IOException {
    server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
    executor = Executors.newSingleThreadExecutor();
    server.setExecutor(executor);
    server.start();
    baseUrl = "http://127.0.0.1:" + server.getAddress().getPort();
    client = new BrokerClient(properties(baseUrl), new ObjectMapper());
  }

  @AfterEach
  void tearDown() {
    server.stop(0);
    executor.shutdownNow();
  }

  private static BrokerProperties properties(String url) {
    return new BrokerProperties(true, url, "test-key", "whyql", "whyql",
        "group", "test-worker", 30_000, 10, 1, 2_000, 2, 1);
  }

  private void context(String path, com.sun.net.httpserver.HttpHandler handler) {
    server.createContext(path, handler);
  }

  private static String requestBody(HttpExchange exchange) throws IOException {
    return new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
  }

  private static void respond(HttpExchange exchange, int status, String body)
      throws IOException {
    byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
    exchange.getResponseHeaders().set("Content-Type", "application/json");
    exchange.sendResponseHeaders(status, bytes.length == 0 ? -1 : bytes.length);
    if (bytes.length > 0) {
      try (OutputStream out = exchange.getResponseBody()) {
        out.write(bytes);
      }
    }
    exchange.close();
  }

  private static String eventJson(String eventId, long offset) {
    return "{\"event_id\":\"" + eventId + "\",\"topic\":\"whyql.query.requested\","
        + "\"offset\":" + offset + ",\"timestamp\":\"2026-12-13T00:00:00Z\","
        + "\"payload\":{\"probe\":true},\"metadata\":{\"source\":\"test\"}}";
  }

  @Test
  void publishUsesBearerHeaderAndStableEventId() {
    AtomicReference<String> authorization = new AtomicReference<>();
    AtomicReference<String> body = new AtomicReference<>();
    context("/v1/topics/whyql.query.requested/events", exchange -> {
      authorization.set(exchange.getRequestHeaders().getFirst("Authorization"));
      body.set(requestBody(exchange));
      respond(exchange, 201, eventJson("evt-1", 7));
    });

    BrokerEvent event = client.publishJson("whyql.query.requested", "evt-1",
        "{\"jobId\":\"j1\"}", Map.of("source", "whyql"));

    assertEquals("Bearer test-key", authorization.get());
    assertTrue(body.get().contains("\"event_id\":\"evt-1\""));
    assertTrue(body.get().contains("\"payload\":{\"jobId\":\"j1\"}"));
    assertTrue(body.get().contains("\"metadata\":{\"source\":\"whyql\"}"));
    assertEquals(7, event.offset());
    assertEquals("evt-1", event.eventId());
    assertEquals(true, event.payload().get("probe").asBoolean());
  }

  @Test
  void createTopicTreatsConflictAsSuccess() {
    context("/v1/topics", exchange -> respond(exchange, 409,
        "{\"error\":{\"code\":\"topic_already_exists\",\"message\":\"exists\"}}"));

    client.ensureTopic("whyql.query.requested");

    // No exception means 409 was accepted.
  }

  @Test
  void unauthorizedIsNotRetried() {
    AtomicInteger calls = new AtomicInteger();
    context("/v1/topics", exchange -> {
      calls.incrementAndGet();
      respond(exchange, 401,
          "{\"error\":{\"code\":\"unauthorized\",\"message\":\"bad key\"}}");
    });

    BrokerAuthException failure = assertThrows(BrokerAuthException.class,
        () -> client.ensureTopic("whyql.query.requested"));

    assertEquals("unauthorized", failure.code());
    assertEquals(1, calls.get());
  }

  @Test
  void serverErrorsAreRetriedWithBackoff() {
    AtomicInteger calls = new AtomicInteger();
    context("/v1/topics", exchange -> {
      int call = calls.incrementAndGet();
      if (call <= 2) {
        respond(exchange, 500,
            "{\"error\":{\"code\":\"server_error\",\"message\":\"temporary\"}}");
      } else {
        respond(exchange, 201, "{\"name\":\"whyql.query.requested\"}");
      }
    });

    client.ensureTopic("whyql.query.requested");

    assertEquals(3, calls.get());
  }

  @Test
  void notFoundIsNotRetried() {
    AtomicInteger calls = new AtomicInteger();
    context("/v1/topics", exchange -> {
      calls.incrementAndGet();
      respond(exchange, 404,
          "{\"error\":{\"code\":\"topic_not_found\",\"message\":\"missing\"}}");
    });

    BrokerException failure = assertThrows(BrokerException.class,
        () -> client.ensureTopic("whyql.query.requested"));

    assertEquals(404, failure.status());
    assertEquals(1, calls.get());
  }

  @Test
  void readEventsUsesNextOffsetAndHasMore() {
    context("/v1/topics/whyql.query.requested/events", exchange -> {
      String body = "{\"events\":[" + eventJson("evt-1", 0) + ","
          + eventJson("evt-2", 1) + "],\"next_offset\":2,\"has_more\":false}";
      respond(exchange, 200, body);
    });

    BrokerClient.EventPage page = client.readEvents("whyql.query.requested", 0, 10);

    assertEquals(2, page.events().size());
    assertEquals(2, page.nextOffset());
    assertFalse(page.hasMore());
  }

  @Test
  void pollAndAckCarrySessionTokenInBodyOnly() {
    AtomicReference<String> pollBody = new AtomicReference<>();
    AtomicReference<String> ackBody = new AtomicReference<>();
    context("/v1/consumer-groups/whyql-query-requested/poll", exchange -> {
      pollBody.set(requestBody(exchange));
      respond(exchange, 200,
          "{\"events\":[" + eventJson("evt-1", 3) + "],\"lag\":0}");
    });
    context("/v1/consumer-groups/whyql-query-requested/ack", exchange -> {
      ackBody.set(requestBody(exchange));
      respond(exchange, 200, "{\"acked\":1}");
    });

    List<BrokerEvent> events = client.pollConsumerGroup("whyql-query-requested",
        "worker-1", "eb_cons_test", 10);
    client.ackConsumerGroup("whyql-query-requested", "worker-1", "eb_cons_test",
        events.stream().map(BrokerEvent::offset).toList());

    assertEquals(1, events.size());
    assertEquals(3, events.get(0).offset());
    assertTrue(pollBody.get().contains("\"session_token\":\"eb_cons_test\""));
    assertTrue(ackBody.get().contains("\"offsets\":[3]"));
  }

  @Test
  void oversizedPayloadIsRejectedBeforeAnyHttpCall() {
    AtomicInteger calls = new AtomicInteger();
    context("/v1/topics/whyql.query.requested/events", exchange -> {
      calls.incrementAndGet();
      respond(exchange, 201, eventJson("evt-1", 0));
    });
    String payload = "{\"data\":\"" + "x".repeat(1024 * 1024) + "\"}";

    BrokerException failure = assertThrows(BrokerException.class,
        () -> client.publishJson("whyql.query.requested", "evt-1", payload, Map.of()));

    assertEquals(413, failure.status());
    assertEquals(0, calls.get());
  }
}
