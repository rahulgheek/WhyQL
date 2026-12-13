package com.whyql.whyql.shared.broker;

import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.Map;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

/**
 * Canonical broker event shape returned by publish, read and poll. Field names
 * are mapped manually because the broker uses snake_case while the app's
 * Jackson configuration is camelCase.
 */
public record BrokerEvent(
    String eventId,
    String topic,
    long offset,
    String timestamp,
    JsonNode payload,
    Map<String, Object> metadata
) {

  public static BrokerEvent fromJson(JsonNode node, ObjectMapper objectMapper) {
    if (node == null || !node.isObject()) {
      throw new IllegalArgumentException("broker event is not a JSON object");
    }
    Map<String, Object> metadata = new LinkedHashMap<>();
    JsonNode meta = node.path("metadata");
    if (meta.isObject()) {
      for (Map.Entry<String, JsonNode> entry : meta.properties()) {
        metadata.put(entry.getKey(), objectMapper.convertValue(entry.getValue(), Object.class));
      }
    }
    return new BrokerEvent(
        text(node, "event_id"),
        text(node, "topic"),
        node.path("offset").asLong(-1),
        text(node, "timestamp"),
        node.get("payload"),
        Collections.unmodifiableMap(metadata));
  }

  private static String text(JsonNode node, String field) {
    JsonNode value = node.get(field);
    return value == null || value.isNull() ? null : value.asText();
  }
}
