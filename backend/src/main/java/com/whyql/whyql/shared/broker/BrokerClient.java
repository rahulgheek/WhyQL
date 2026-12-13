package com.whyql.whyql.shared.broker;

import java.io.IOException;
import java.io.InputStream;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.ThreadLocalRandom;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.node.ObjectNode;

/**
 * One HTTP client for the hosted Rust Event Broker. All auth headers, JSON
 * mapping, timeouts and retry policy live here so callers never handle raw
 * HTTP. The API key is kept in a private field and is never logged.
 *
 * <p>Retries cover network errors, 429 and 5xx with exponential backoff and
 * jitter. 400/401/403/404/413 are surfaced immediately. A 409 is returned to
 * the caller; topic and group creation treat it as success.</p>
 */
public final class BrokerClient {

  private static final int MAX_PAYLOAD_BYTES = 1024 * 1024;

  private final BrokerProperties properties;
  private final ObjectMapper objectMapper;
  private final HttpClient http;
  private final String baseUrl;
  private final String authorization;

  public BrokerClient(BrokerProperties properties, ObjectMapper objectMapper) {
    if (properties.apiKey() == null || properties.apiKey().isBlank()) {
      throw new IllegalStateException(
          "BROKER_API_KEY is required when BROKER_ENABLED=true");
    }
    this.properties = properties;
    this.objectMapper = objectMapper;
    this.baseUrl = properties.url();
    this.authorization = "Bearer " + properties.apiKey();
    this.http = HttpClient.newBuilder()
        .connectTimeout(Duration.ofMillis(Math.min(properties.requestTimeoutMs(), 10_000)))
        .followRedirects(HttpClient.Redirect.NORMAL)
        .version(HttpClient.Version.HTTP_1_1)
        .build();
  }

  /** Idempotent topic creation. 409 topic_already_exists is success. */
  public void ensureTopic(String topic) {
    ObjectNode body = objectMapper.createObjectNode();
    body.put("name", topic);
    try {
      execute(post("/v1/topics", body));
    } catch (BrokerException e) {
      if (e.status() == 409) {
        return;
      }
      throw e;
    }
  }

  /** Publishes an already-serialized JSON object with a stable event id. */
  public BrokerEvent publishJson(String topic, String eventId, String payloadJson,
      Map<String, String> metadata) {
    JsonNode payload;
    try {
      payload = objectMapper.readTree(payloadJson);
    } catch (Exception e) {
      throw new BrokerException(0, "invalid_payload",
          "Broker payload is not valid JSON", e);
    }
    return publish(topic, eventId, payload, metadata);
  }

  /** Publishes a JSON object and returns the canonical event with its offset. */
  public BrokerEvent publish(String topic, String eventId, JsonNode payload,
      Map<String, String> metadata) {
    if (payload == null || !payload.isObject()) {
      throw new BrokerException(0, "invalid_payload",
          "Broker payload must be a JSON object");
    }
    ObjectNode body = objectMapper.createObjectNode();
    if (eventId != null && !eventId.isBlank()) {
      body.put("event_id", eventId);
    }
    body.set("payload", payload);
    if (metadata != null && !metadata.isEmpty()) {
      ObjectNode meta = body.putObject("metadata");
      metadata.forEach((key, value) -> {
        if (key != null && value != null) {
          meta.put(key, value);
        }
      });
    }
    String json = body.toString();
    if (json.getBytes(StandardCharsets.UTF_8).length > MAX_PAYLOAD_BYTES) {
      throw new BrokerException(413, "payload_too_large",
          "Broker event exceeds the 1 MiB payload limit");
    }
    HttpResponse<String> response = execute(
        post("/v1/topics/" + pathSegment(topic) + "/events", json));
    return parseEvent(readTree(response.body()));
  }

  /** Bounded read, using next_offset for the next page. */
  public EventPage readEvents(String topic, long fromOffset, int limit) {
    int effectiveLimit = limit <= 0 ? 100 : Math.min(limit, 1_000);
    String path = "/v1/topics/" + pathSegment(topic) + "/events?from_offset="
        + Math.max(0, fromOffset) + "&limit=" + effectiveLimit;
    JsonNode root = readTree(execute(get(path)).body());
    List<BrokerEvent> events = parseEvents(root.path("events"));
    long nextOffset = root.path("next_offset").asLong(fromOffset + events.size());
    return new EventPage(events, nextOffset, root.path("has_more").asBoolean(false));
  }

  /** Idempotent group creation. 409 consumer_group_already_exists is success. */
  public void createConsumerGroup(String group, String topic, long ackTimeoutMs) {
    ObjectNode body = objectMapper.createObjectNode();
    body.put("name", group);
    body.put("topic", topic);
    body.put("ack_timeout_ms", ackTimeoutMs);
    try {
      execute(post("/v1/consumer-groups", body));
    } catch (BrokerException e) {
      if (e.status() == 409) {
        return;
      }
      throw e;
    }
  }

  /** Joins a group and returns the one-time session token (never logged). */
  public String joinConsumerGroup(String group, String consumerId) {
    ObjectNode body = objectMapper.createObjectNode();
    body.put("consumer_id", consumerId);
    JsonNode root = readTree(execute(
        post("/v1/consumer-groups/" + pathSegment(group) + "/join", body)).body());
    String token = root.path("session_token").asText("");
    if (token.isBlank()) {
      throw new BrokerException(0, "invalid_response",
          "Broker join response did not include session_token");
    }
    return token;
  }

  /** Polls for a batch; the session token travels in the JSON body only. */
  public List<BrokerEvent> pollConsumerGroup(String group, String consumerId,
      String sessionToken, int maxEvents) {
    int effectiveMax = maxEvents <= 0 ? 10 : Math.min(maxEvents, 100);
    ObjectNode body = objectMapper.createObjectNode();
    body.put("consumer_id", consumerId);
    body.put("session_token", sessionToken);
    body.put("max_events", effectiveMax);
    JsonNode root = readTree(execute(
        post("/v1/consumer-groups/" + pathSegment(group) + "/poll", body)).body());
    return parseEvents(root.path("events"));
  }

  /** Acks only offsets whose handlers returned successfully. */
  public void ackConsumerGroup(String group, String consumerId, String sessionToken,
      List<Long> offsets) {
    if (offsets == null || offsets.isEmpty()) {
      return;
    }
    ObjectNode body = objectMapper.createObjectNode();
    body.put("consumer_id", consumerId);
    body.put("session_token", sessionToken);
    var array = body.putArray("offsets");
    offsets.forEach(array::add);
    execute(post("/v1/consumer-groups/" + pathSegment(group) + "/ack", body));
  }

  /** Leaves on shutdown. An already-gone session is harmless. */
  public void leaveConsumerGroup(String group, String consumerId, String sessionToken) {
    ObjectNode body = objectMapper.createObjectNode();
    body.put("consumer_id", consumerId);
    body.put("session_token", sessionToken);
    try {
      execute(post("/v1/consumer-groups/" + pathSegment(group) + "/leave", body));
    } catch (BrokerException e) {
      if (e.status() == 404 || e.status() == 409) {
        return;
      }
      throw e;
    }
  }

  /**
   * Opens the SSE endpoint. Non-2xx responses are mapped to typed exceptions;
   * the stream caller owns reconnect/backoff and Last-Event-ID bookkeeping.
   */
  public StreamConnection openEventStream(String topic, long fromOffset,
      String subscriber, Long lastEventId) {
    String path = "/v1/topics/" + pathSegment(topic)
        + "/events/stream?from_offset=" + Math.max(0, fromOffset);
    if (subscriber != null && !subscriber.isBlank()) {
      path += "&subscriber=" + querySegment(subscriber);
    }
    HttpRequest.Builder builder = request(path)
        .header("Accept", "text/event-stream");
    if (lastEventId != null && lastEventId >= 0) {
      builder.header("Last-Event-ID", String.valueOf(lastEventId));
    }
    try {
      HttpResponse<InputStream> response = http.send(
          builder.GET().build(), HttpResponse.BodyHandlers.ofInputStream());
      if (response.statusCode() / 100 != 2) {
        String body = new String(response.body().readAllBytes(), StandardCharsets.UTF_8);
        throw toException(response.statusCode(), body);
      }
      return new StreamConnection(response.body());
    } catch (IOException e) {
      throw network(e);
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
      throw new BrokerException(0, "interrupted", "Broker stream interrupted", e);
    }
  }

  /** Parses a broker event from an SSE data frame or a publish response. */
  public BrokerEvent parseEvent(JsonNode node) {
    return BrokerEvent.fromJson(node, objectMapper);
  }

  /** Parses a JSON response body; maps malformed bodies to a typed error. */
  public JsonNode readTree(String json) {
    try {
      return objectMapper.readTree(json);
    } catch (Exception e) {
      throw new BrokerException(0, "invalid_response",
          "Broker returned invalid JSON", e);
    }
  }

  private HttpResponse<String> execute(HttpRequest request) {
    int attempt = 0;
    while (true) {
      try {
        HttpResponse<String> response = http.send(
            request, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
        int status = response.statusCode();
        if (status >= 200 && status < 300) {
          return response;
        }
        BrokerException failure = toException(status, response.body());
        if (!failure.retryable() || attempt >= properties.maxRetries()) {
          throw failure;
        }
        sleepBeforeRetry(attempt++, response.headers().firstValue("Retry-After"));
      } catch (IOException e) {
        if (attempt >= properties.maxRetries()) {
          throw network(e);
        }
        sleepBeforeRetry(attempt++, Optional.empty());
      } catch (InterruptedException e) {
        Thread.currentThread().interrupt();
        throw new BrokerException(0, "interrupted", "Broker request interrupted", e);
      }
    }
  }

  private BrokerException toException(int status, String body) {
    String code = "http_" + status;
    String message = "Broker request failed with HTTP " + status;
    if (body != null && !body.isBlank()) {
      try {
        JsonNode error = objectMapper.readTree(body).path("error");
        if (error.isObject()) {
          if (error.hasNonNull("code")) {
            code = error.get("code").asText(code);
          }
          if (error.hasNonNull("message")) {
            message = error.get("message").asText(message);
          }
        }
      } catch (Exception ignored) {
        // Keep the status-based fallback message.
      }
    }
    if (status == 401) {
      return new BrokerAuthException(code, message);
    }
    return new BrokerException(status, code, message);
  }

  private BrokerException network(IOException failure) {
    return new BrokerException(0, "network_error",
        "Broker request failed: " + failure.getMessage(), failure);
  }

  private void sleepBeforeRetry(int attempt, Optional<String> retryAfter) {
    long delay = retryAfter
        .flatMap(BrokerClient::parseSeconds)
        .map(seconds -> Math.min(seconds * 1_000, 30_000))
        .orElseGet(() -> backoff(attempt));
    try {
      Thread.sleep(delay);
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
      throw new BrokerException(0, "interrupted", "Broker retry interrupted", e);
    }
  }

  private long backoff(int attempt) {
    long base = properties.retryBaseDelayMs() * (1L << Math.min(attempt, 6));
    long jitter = ThreadLocalRandom.current().nextLong(Math.max(1, base / 2));
    return Math.min(base + jitter, 30_000);
  }

  private HttpRequest.Builder request(String path) {
    return HttpRequest.newBuilder()
        .uri(URI.create(baseUrl + path))
        .timeout(Duration.ofMillis(properties.requestTimeoutMs()))
        .header("Authorization", authorization)
        .header("Accept", "application/json");
  }

  private HttpRequest post(String path, ObjectNode body) {
    return post(path, body.toString());
  }

  private HttpRequest post(String path, String json) {
    return request(path)
        .header("Content-Type", "application/json")
        .POST(HttpRequest.BodyPublishers.ofString(json, StandardCharsets.UTF_8))
        .build();
  }

  private HttpRequest get(String path) {
    return request(path).GET().build();
  }

  private List<BrokerEvent> parseEvents(JsonNode eventsNode) {
    if (eventsNode == null || !eventsNode.isArray()) {
      return List.of();
    }
    List<BrokerEvent> events = new ArrayList<>(eventsNode.size());
    for (JsonNode event : eventsNode.values()) {
      events.add(parseEvent(event));
    }
    return List.copyOf(events);
  }

  private static Optional<Long> parseSeconds(String value) {
    try {
      return Optional.of(Long.parseLong(value.trim()));
    } catch (RuntimeException ignored) {
      return Optional.empty();
    }
  }

  private static String pathSegment(String value) {
    return URLEncoder.encode(value == null ? "" : value, StandardCharsets.UTF_8)
        .replace("+", "%20");
  }

  private static String querySegment(String value) {
    return URLEncoder.encode(value, StandardCharsets.UTF_8).replace("+", "%20");
  }

  /** One page of the read API. */
  public record EventPage(List<BrokerEvent> events, long nextOffset, boolean hasMore) {
  }

  /** An open SSE response body; closing it unblocks the reader. */
  public static final class StreamConnection implements AutoCloseable {

    private final InputStream body;

    private StreamConnection(InputStream body) {
      this.body = body;
    }

    public InputStream body() {
      return body;
    }

    @Override
    public void close() throws IOException {
      body.close();
    }
  }
}
