package com.whyql.whyql.auth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.client.ExpectedCount.once;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.header;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.jsonPath;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.method;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.requestTo;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withStatus;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withSuccess;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Duration;
import java.util.Base64;

import java.net.URLEncoder;

import org.junit.jupiter.api.Test;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.web.client.RestTemplate;

import com.whyql.whyql.auth.store.HttpRefreshTokenStore;

/**
 * Verifies the HTTP-bridge refresh-token transport against a mocked Cacheify
 * data plane: the 30-day TTL on create, GET-then-DEL consumption (GETDEL is
 * not in Cacheify's supported command set), single-winner semantics when two
 * callers race, nil → empty parity, and DELETE on revoke.
 */
class HttpRefreshTokenStoreTest {

  private static final String BASE = "https://cacheify.test";
  /** 30 days in milliseconds (expiresInMs on the string plane). */
  private static final long TTL_MS = Duration.ofDays(30).toMillis();

  private static record Harness(HttpRefreshTokenStore store, MockRestServiceServer server) {}

  private static Harness harness() {
    RestTemplate rt = new RestTemplate();
    MockRestServiceServer server = MockRestServiceServer.bindTo(rt).build();
    HttpRefreshTokenStore store =
        new HttpRefreshTokenStore(rt, BASE, "rdb_1", "rk_testkey", () -> "tok");
    return new Harness(store, server);
  }

  /** Mirrors the store's keying: whyql:refresh:{base64url(sha256(token))}. */
  private static String expectedKey(String token) {
    return "whyql%3Arefresh%3A" + hashOf(token);
  }

  @Test
  void createPutsUserIdWithThirtyDayTtl() {
    Harness h = harness();
    h.server.expect(once(), requestTo(BASE + "/api/data/rdb_1/strings/" + expectedKey("tok")))
        .andExpect(method(HttpMethod.PUT))
        .andExpect(header(HttpHeaders.AUTHORIZATION, "Bearer rk_testkey"))
        .andExpect(jsonPath("$.value").value("user-42"))
        .andExpect(jsonPath("$.expiresInMs").value((int) TTL_MS))
        .andRespond(withSuccess("{\"success\":true}", MediaType.APPLICATION_JSON));

    String token = h.store.create("user-42");
    assertThat(token).isEqualTo("tok"); // deterministic supplier (72-char shape tested by format)
    h.server.verify();
  }

  @Test
  void consumeReadsThenDeletes() {
    Harness h = harness();
    h.server.expect(once(), requestTo(BASE + "/api/data/rdb_1/command"))
        .andExpect(method(HttpMethod.POST))
        .andExpect(header(HttpHeaders.AUTHORIZATION, "Bearer rk_testkey"))
        .andExpect(jsonPath("$.command").value("GET"))
        .andExpect(jsonPath("$.args[0]").value(rawKeyHash("tok")))
        .andRespond(withSuccess("{\"success\":true,\"data\":\"user-42\"}",
            MediaType.APPLICATION_JSON));
    h.server.expect(once(), requestTo(BASE + "/api/data/rdb_1/command"))
        .andExpect(method(HttpMethod.POST))
        .andExpect(jsonPath("$.command").value("DEL"))
        .andExpect(jsonPath("$.args[0]").value(rawKeyHash("tok")))
        .andRespond(withSuccess("{\"success\":true,\"data\":{\"result\":1}}",
            MediaType.APPLICATION_JSON));

    assertThat(h.store.consume("tok")).contains("user-42");
    h.server.verify();
  }

  @Test
  void consumeAcceptsResultEnvelopeVariant() {
    Harness h = harness();
    h.server.expect(once(), requestTo(BASE + "/api/data/rdb_1/command"))
        .andRespond(withSuccess("{\"success\":true,\"data\":{\"result\":\"user-42\"}}",
            MediaType.APPLICATION_JSON));
    h.server.expect(once(), requestTo(BASE + "/api/data/rdb_1/command"))
        .andRespond(withSuccess("{\"success\":true,\"data\":{\"result\":1}}",
            MediaType.APPLICATION_JSON));

    assertThat(h.store.consume("tok")).contains("user-42");
    h.server.verify();
  }

  @Test
  void consumeLosesWhenAnotherCallerDeletesFirst() {
    Harness h = harness();
    h.server.expect(once(), requestTo(BASE + "/api/data/rdb_1/command"))
        .andRespond(withSuccess("{\"success\":true,\"data\":\"user-42\"}",
            MediaType.APPLICATION_JSON));
    h.server.expect(once(), requestTo(BASE + "/api/data/rdb_1/command"))
        .andRespond(withSuccess("{\"success\":true,\"data\":{\"result\":0}}",
            MediaType.APPLICATION_JSON));

    assertThat(h.store.consume("tok")).isEmpty();
    h.server.verify();
  }

  @Test
  void consumeNilReadsAsEmpty() {
    Harness h = harness();
    h.server.expect(once(), requestTo(BASE + "/api/data/rdb_1/command"))
        .andExpect(jsonPath("$.command").value("GET"))
        .andRespond(withSuccess("{\"success\":true,\"data\":null}", MediaType.APPLICATION_JSON));

    assertThat(h.store.consume("tok")).isEmpty();
    h.server.verify();
  }

  @Test
  void revokeIssuesDeleteOnKeysResource() {
    Harness h = harness();
    h.server.expect(once(), requestTo(BASE + "/api/data/rdb_1/keys/" + expectedKey("tok")))
        .andExpect(method(HttpMethod.DELETE))
        .andRespond(withSuccess("{\"success\":true}", MediaType.APPLICATION_JSON));

    h.store.revoke("tok");
    h.server.verify();
  }

  private static String rawKeyHash(String token) {
    return "whyql:refresh:" + hashOf(token);
  }

  private static String hashOf(String token) {
    byte[] hash = null;
    try {
      hash = MessageDigest.getInstance("SHA-256").digest(token.getBytes(StandardCharsets.UTF_8));
    } catch (Exception e) {
      throw new IllegalStateException(e);
    }
    return Base64.getUrlEncoder().withoutPadding().encodeToString(hash);
  }
}
