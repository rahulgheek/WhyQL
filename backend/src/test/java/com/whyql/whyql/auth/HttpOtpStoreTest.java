package com.whyql.whyql.auth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.test.web.client.ExpectedCount.once;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.header;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.jsonPath;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.method;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.requestTo;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withStatus;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withSuccess;

import java.time.Duration;

import org.junit.jupiter.api.Test;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.web.client.RestTemplate;

import com.whyql.whyql.auth.store.HttpOtpStore;

/**
 * Verifies the HTTP-bridge OTP transport against a mocked Cacheify data plane:
 * exact URLs (URL-encoded keys), the mandated TTL body, envelope decoding,
 * 404 → nil-read parity, and that transient faults surface instead of
 * silently pretending the OTP never existed.
 */
class HttpOtpStoreTest {

  private static final String BASE = "https://cacheify.test";
  private static final String KEY_ENC = "whyql%3Aotp%3Auser%40mail.com";

  private static record Harness(HttpOtpStore store, MockRestServiceServer server) {}

  private static Harness harness() {
    RestTemplate rt = new RestTemplate();
    MockRestServiceServer server = MockRestServiceServer.bindTo(rt).build();
    HttpOtpStore store = new HttpOtpStore(rt, BASE, "rdb_1", "rk_testkey");
    return new Harness(store, server);
  }

  @Test
  void storeOtpHashPutsStringWithFiveMinuteTtl() {
    Harness h = harness();
    h.server.expect(once(), requestTo(BASE + "/api/data/rdb_1/strings/" + KEY_ENC))
        .andExpect(method(HttpMethod.PUT))
        .andExpect(header(HttpHeaders.AUTHORIZATION, "Bearer rk_testkey"))
        .andExpect(jsonPath("$.value").value("<otp-hash>"))
        .andExpect(jsonPath("$.expiresInMs").value((int) Duration.ofMinutes(5).toMillis()))
        .andRespond(withSuccess("{\"success\":true}", MediaType.APPLICATION_JSON));

    h.store.storeOtpHash("User@mail.com", "<otp-hash>");
    h.server.verify();
  }

  @Test
  void getOtpHashDecodesEnvelopeValue() {
    Harness h = harness();
    h.server.expect(once(), requestTo(BASE + "/api/data/rdb_1/keys/" + KEY_ENC))
        .andExpect(method(HttpMethod.GET))
        .andExpect(header(HttpHeaders.AUTHORIZATION, "Bearer rk_testkey"))
        .andRespond(withSuccess(
            "{\"success\":true,\"data\":{\"key\":{\"value\":\"hash123\",\"ttlMs\":298000}}}",
            MediaType.APPLICATION_JSON));

    assertThat(h.store.getOtpHash("user@mail.com")).contains("hash123");
    h.server.verify();
  }

  @Test
  void missingOrExpiredKeyReadsAsNil() {
    Harness h = harness();
    h.server.expect(once(), requestTo(BASE + "/api/data/rdb_1/keys/" + KEY_ENC))
        .andRespond(withStatus(HttpStatus.NOT_FOUND)
            .body("{\"success\":false,\"error\":{\"code\":\"ERR_NOT_FOUND\",\"message\":\"no key\"}}")
            .contentType(MediaType.APPLICATION_JSON));

    assertThat(h.store.getOtpHash("user@mail.com")).isEmpty();
  }

  @Test
  void transientFaultsAreNotDisguisedAsNil() {
    Harness h = harness();
    h.server.expect(once(), requestTo(BASE + "/api/data/rdb_1/keys/" + KEY_ENC))
        .andRespond(withStatus(HttpStatus.SERVICE_UNAVAILABLE)
            .body("{\"success\":false,\"error\":{\"code\":\"ERR_SERVICE_UNAVAILABLE\"}}")
            .contentType(MediaType.APPLICATION_JSON));

    assertThatThrownBy(() -> h.store.getOtpHash("user@mail.com"))
        .isInstanceOf(org.springframework.web.client.HttpStatusCodeException.class);
  }

  @Test
  void deleteOtpHashIssuesDeleteOnKeysResource() {
    Harness h = harness();
    h.server.expect(once(), requestTo(BASE + "/api/data/rdb_1/keys/" + KEY_ENC))
        .andExpect(method(HttpMethod.DELETE))
        .andRespond(withSuccess("{\"success\":true}", MediaType.APPLICATION_JSON));

    h.store.deleteOtpHash("User@mail.com");
    h.server.verify();
  }
}
