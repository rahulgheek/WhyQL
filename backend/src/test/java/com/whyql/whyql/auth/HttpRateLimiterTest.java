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

import org.junit.jupiter.api.Test;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.test.web.client.ExpectedCount;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.web.client.RestTemplate;

import com.whyql.whyql.auth.store.HttpRateLimiter;

/**
 * Verifies the HTTP-bridge rate limiter against a mocked Cacheify command
 * plane: GET/INCR/EXPIRE/DEL semantics with the TTL-only-on-create contract,
 * nil→0 reading like Redis, short-circuit resend gating, and transient
 * faults surfacing instead of reading as zero attempts.
 */
class HttpRateLimiterTest {

  private static final String BASE = "https://cacheify.test";
  private static final String CMD = BASE + "/api/data/rdb_1/command";
  private static final String ATTEMPTS = "whyql:otp:attempts:u@mail.com";
  private static final String RESEND_EMAIL = "whyql:otp:resends:email:u@mail.com";
  private static final String RESEND_IP = "whyql:otp:resends:ip:10.0.0.1";

  private static record Harness(HttpRateLimiter limiter, MockRestServiceServer server) {}

  private static Harness harness() {
    RestTemplate rt = new RestTemplate();
    MockRestServiceServer server = MockRestServiceServer.bindTo(rt).build();
    HttpRateLimiter limiter = new HttpRateLimiter(rt, BASE, "rdb_1", "rk_testkey");
    return new Harness(limiter, server);
  }

  /** One POST /command with the Bearer key; data returns the scalar expected result. */
  private static void command(MockRestServiceServer server, String verb, String key,
      Object expectedResult) {
    server.expect(once(), requestTo(CMD))
        .andExpect(method(HttpMethod.POST))
        .andExpect(header(HttpHeaders.AUTHORIZATION, "Bearer rk_testkey"))
        .andExpect(jsonPath("$.command").value(verb))
        .andExpect(jsonPath("$.args[0]").value(key))
        .andRespond(expectedResult == null
            ? withSuccess("{\"success\":true,\"data\":null}", MediaType.APPLICATION_JSON)
            : withSuccess("{\"success\":true,\"data\":" + expectedResult + "}",
                MediaType.APPLICATION_JSON));
  }

  /** EXPIRE with the exact seconds argument (command plane uses Redis seconds). */
  private static void expireCommand(MockRestServiceServer server, String key, long seconds) {
    server.expect(once(), requestTo(CMD))
        .andExpect(method(HttpMethod.POST))
        .andExpect(header(HttpHeaders.AUTHORIZATION, "Bearer rk_testkey"))
        .andExpect(jsonPath("$.command").value("EXPIRE"))
        .andExpect(jsonPath("$.args[0]").value(key))
        .andExpect(jsonPath("$.args[1]").value((int) seconds))
        .andRespond(withSuccess("{\"success\":true,\"data\":1}", MediaType.APPLICATION_JSON));
  }

  private static final long ATTEMPT_TTL = 300;
  private static final long RESEND_TTL = 3600;

  @Test
  void attemptsReadsCounterAndTreatsNilAsZero() {
    Harness h = harness();
    command(h.server, "GET", ATTEMPTS, "2");
    // fresh window: nil → 0, like a Redis nil read
    command(h.server, "GET", ATTEMPTS, null);

    assertThat(h.limiter.attempts("U@mail.com")).isEqualTo(2);
    assertThat(h.limiter.attempts("u@mail.com")).isEqualTo(0);
    h.server.verify();
  }

  @Test
  void recordAttemptIncrementsAndExpiriesOnFirst() {
    Harness h = harness();
    command(h.server, "INCR", ATTEMPTS, "1");
    expireCommand(h.server, ATTEMPTS, ATTEMPT_TTL);
    assertThat(h.limiter.recordAttempt("u@mail.com")).isEqualTo(1);
    h.server.verify();
  }

  @Test
  void recordAttemptAfterFirstDoesNotExtendWindow() {
    Harness h = harness();
    command(h.server, "INCR", ATTEMPTS, "3");
    // NO EXPIRE expected: MockRestServiceServer fails on any extra request.
    assertThat(h.limiter.recordAttempt("u@mail.com")).isEqualTo(3);
    h.server.verify();
  }

  @Test
  void resetAttemptsDeletesCounter() {
    Harness h = harness();
    command(h.server, "DEL", ATTEMPTS, "1");
    h.limiter.resetAttempts("u@mail.com");
    h.server.verify();
  }

  @Test
  void canResendChecksBothCounters() {
    Harness h = harness();
    command(h.server, "GET", RESEND_EMAIL, "1");
    command(h.server, "GET", RESEND_IP, "2");
    assertThat(h.limiter.canResend("u@mail.com", "10.0.0.1")).isTrue();

    // email counter exhausted → short-circuit after the first GET
    Harness h2 = harness();
    command(h2.server, "GET", RESEND_EMAIL, "3");
    assertThat(h2.limiter.canResend("u@mail.com", "10.0.0.1")).isFalse();
    h.server.verify();
    h2.server.verify();
  }

  @Test
  void recordResendTicksEmailAndIpCounters() {
    Harness h = harness();
    command(h.server, "INCR", RESEND_EMAIL, "1");
    expireCommand(h.server, RESEND_EMAIL, RESEND_TTL);
    command(h.server, "INCR", RESEND_IP, "1");
    expireCommand(h.server, RESEND_IP, RESEND_TTL);

    h.limiter.recordResend("u@mail.com", "10.0.0.1");
    h.server.verify();
  }

  @Test
  void transientFaultsSurfaceInsteadOfReadingZero() {
    Harness h = harness();
    h.server.expect(ExpectedCount.once(), requestTo(CMD))
        .andRespond(withStatus(HttpStatus.SERVICE_UNAVAILABLE)
            .body("{\"success\":false,\"error\":{\"code\":\"ERR_SERVICE_UNAVAILABLE\"}}")
            .contentType(MediaType.APPLICATION_JSON));

    assertThatThrownBy(() -> h.limiter.attempts("u@mail.com"))
        .isInstanceOf(org.springframework.web.client.HttpStatusCodeException.class);
  }
}
