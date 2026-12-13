package com.whyql.whyql.shared.broker;

import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * Rust Event Broker wiring. {@code apiKey} is a secret and is deliberately
 * redacted from {@link #toString()}; never log it or put it in a URL.
 *
 * <p>Logical pipeline names are namespaced by {@code topicPrefix}, so a
 * {@code query.requested} stage becomes {@code whyql.query.requested} on the
 * broker. Consumer groups are namespaced by {@code consumerGroupPrefix}.</p>
 */
@ConfigurationProperties(prefix = "whyql.broker")
public record BrokerProperties(
    boolean enabled,
    String url,
    String apiKey,
    String topicPrefix,
    String consumerGroupPrefix,
    String consumerMode,
    String consumerId,
    long ackTimeoutMs,
    int pollMaxEvents,
    long pollIntervalMs,
    long requestTimeoutMs,
    int maxRetries,
    long retryBaseDelayMs
) {

  public BrokerProperties {
    url = blankToDefault(url, "https://rust-event-broker.bot-keep.xyz");
    url = stripTrailingSlash(url);
    apiKey = apiKey == null ? "" : apiKey.trim();
    topicPrefix = namespace(blankToDefault(topicPrefix, "whyql"));
    consumerGroupPrefix = namespace(blankToDefault(consumerGroupPrefix, "whyql"));
    consumerMode = blankToDefault(consumerMode, "group").toLowerCase();
    consumerId = consumerId == null ? "" : consumerId.trim();
    if (ackTimeoutMs <= 0) {
      ackTimeoutMs = 300_000;
    }
    if (pollMaxEvents <= 0 || pollMaxEvents > 100) {
      pollMaxEvents = 10;
    }
    if (pollIntervalMs < 0) {
      pollIntervalMs = 500;
    }
    if (requestTimeoutMs <= 0) {
      requestTimeoutMs = 10_000;
    }
    if (maxRetries < 0) {
      maxRetries = 5;
    }
    if (retryBaseDelayMs <= 0) {
      retryBaseDelayMs = 250;
    }
  }

  /** Broker topic for a logical stage name, e.g. whyql.query.requested. */
  public String topic(String logicalTopic) {
    String logical = trimDots(logicalTopic == null ? "" : logicalTopic);
    return logical.isEmpty() ? topicPrefix : topicPrefix + "." + logical;
  }

  /** Consumer group name for a stage, e.g. whyql-query-requested. */
  public String group(String stage) {
    String suffix = stage == null ? "" : stage.trim();
    return suffix.isEmpty() ? consumerGroupPrefix : consumerGroupPrefix + "-" + suffix;
  }

  @Override
  public String toString() {
    return "BrokerProperties[enabled=" + enabled + ", url=" + url + ", apiKey=<redacted>]";
  }

  private static String blankToDefault(String value, String fallback) {
    return value == null || value.isBlank() ? fallback : value.trim();
  }

  private static String trimDots(String value) {
    String result = value;
    while (result.startsWith(".")) {
      result = result.substring(1);
    }
    while (result.endsWith(".")) {
      result = result.substring(0, result.length() - 1);
    }
    return result;
  }

  private static String namespace(String value) {
    String result = trimDots(value);
    return result.isEmpty() ? "whyql" : result;
  }

  private static String stripTrailingSlash(String value) {
    String result = value;
    while (result.endsWith("/")) {
      result = result.substring(0, result.length() - 1);
    }
    return result;
  }
}
