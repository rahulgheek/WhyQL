package com.whyql.whyql.auth.store;

import java.net.URI;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import org.springframework.core.ParameterizedTypeReference;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.ResponseEntity;
import org.springframework.web.client.HttpStatusCodeException;
import org.springframework.web.client.RestTemplate;

/**
 * One Cacheify HTTP data-plane client shared by all {@code Http*Store} transports
 * ({@link HttpOtpStore}, {@link HttpRefreshTokenStore}, {@link HttpRateLimiter}).
 *
 * <p>Endpoints (from the platform's OpenAPI contract / user manual):
 * <ul>
 *   <li>PUT    /api/data/{dbId}/strings/{key}   body {value, expiresInMs}</li>
 *   <li>GET    /api/data/{dbId}/keys/{key}      envelope data.key.{value,ttlMs}; 404 = miss</li>
 *   <li>DELETE /api/data/{dbId}/keys/{key}</li>
 *   <li>POST   /api/data/{dbId}/command         body {command, args[]} → result (nil = null)</li>
 * </ul></p>
 *
 * <p>Key material (Bearer rk_…) lives only inside the JVM: no logging, no
 * client exposure. 404 is a legitimate miss for reads; every other status —
 * 401 (bad/missing key), 429, 503 — surfaces so callers never mask an outage
 * as an empty store.</p>
 */
final class CacheifyHttpSupport {

  /** Response body shape: {"success":true,"data":...} envelopes. */
  private static final ParameterizedTypeReference<Map<String, Object>> ENVELOPE =
      new ParameterizedTypeReference<>() {};

  private final RestTemplate http;
  private final String baseUrl;
  private final String dbId;
  private final String apiKey;

  CacheifyHttpSupport(RestTemplate http, String baseUrl, String dbId, String apiKey) {
    this.http = http;
    this.baseUrl = baseUrl;
    this.dbId = dbId;
    this.apiKey = apiKey;
  }

  /**
   * PUT a string value with the platform's mandatory-expiry TTL (always explicit —
   * Cacheify applies a 24h default otherwise).
   */
  void putString(String logicalKey, Object value, Duration ttl) {
    http.exchange(entityUri("strings", logicalKey), HttpMethod.PUT,
        json(Map.of("value", value, "expiresInMs", ttl.toMillis())), String.class);
  }

  /**
   * GET key detail (key.value + key.ttlMs) — Redis-nil parity: 404 (expired,
   * consumed, or never written) reads as {@link Optional#empty()}.
   */
  @SuppressWarnings("unchecked")
  Optional<Map<String, Object>> keyDetail(String logicalKey) {
    try {
      ResponseEntity<Map<String, Object>> resp = http.exchange(
          entityUri("keys", logicalKey), HttpMethod.GET, json(null), ENVELOPE);
      Map<String, Object> env = resp.getBody();
      if (env == null) {
        return Optional.empty();
      }
      Map<String, Object> data = (Map<String, Object>) env.get("data");
      // (defensive: the envelope shape is data:{key:{…}} per the contract)
      if (data instanceof Map && data.get("key") instanceof Map) {
        Map<String, Object> key = (Map<String, Object>) data.get("key");
        return Optional.of(key);
      }
      return Optional.empty();
    } catch (HttpStatusCodeException e) {
      if (e.getStatusCode().value() == 404) {
        return Optional.empty();
      }
      throw e;
    }
  }

  void deleteKey(String logicalKey) {
    http.exchange(entityUri("keys", logicalKey), HttpMethod.DELETE, json(null), String.class);
  }

  /**
   * Run one Redis command (e.g. GETDEL / INCR / EXPIRE / DEL). Expiry ops use
   * Redis seconds here — the command plane is raw Redis; the HTTP string plane
   * above takes milliseconds (expiresInMs), per the platform contract.
   *
   * <p>Result decode is deliberately tolerant: the pinned contract documents
   * the request {command,args} but the public OpenAPI file doesn't carry the
   * exact result envelope key. Candidates: data is the scalar result, or
   * data.result holds it. Adjust once a live response is observed.</p>
   */
  Object command(String command, List<Object> args) {
    Map<String, Object> body = new LinkedHashMap<>();
    body.put("command", command);
    if (args != null && !args.isEmpty()) {
      body.put("args", args);
    }
    URI uri = URI.create(baseUrl + "/api/data/" + dbId + "/command");
    ResponseEntity<Map<String, Object>> resp = http.exchange(
        uri, HttpMethod.POST, json(body), ENVELOPE);
    Map<String, Object> env = resp.getBody();
    Object data = env == null ? null : env.get("data");
    if (data instanceof Map<?, ?> m && m.containsKey("result")) {
      return m.get("result");
    }
    return data;
  }

  /** Logical store key → url-encoded physical REST path (covers ":" and "@" in emails). */
  private URI entityUri(String resource, String logicalKey) {
    return URI.create(baseUrl + "/api/data/" + dbId + "/" + resource + "/"
        + URLEncoder.encode(logicalKey, StandardCharsets.UTF_8));
  }

  private HttpEntity<Map<String, Object>> json(Map<String, Object> body) {
    HttpHeaders headers = new HttpHeaders();
    headers.set(HttpHeaders.AUTHORIZATION, "Bearer " + apiKey);
    headers.set(HttpHeaders.CONTENT_TYPE, "application/json");
    return new HttpEntity<>(body, headers);
  }
}
