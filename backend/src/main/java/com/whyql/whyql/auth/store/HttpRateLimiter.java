package com.whyql.whyql.auth.store;

import java.time.Duration;
import java.util.List;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Repository;
import org.springframework.web.client.RestTemplate;

/**
 * {@link RateLimiter} over the Cacheify HTTP data plane. Selected with
 * {@code cacheify.transport=http}; {@link RedisRateLimiter} is the default
 * transport and the service layer never learns the difference.
 *
 * <p>Counters via the command plane (Redis semantics apply):
 * attempts        GET/INCR/DEL on whyql:otp:attempts:{email}     (TTL 300 s)
 * resend email/ip GET/INCR on whyql:otp:resends:email:{email}    (TTL 3600 s)
 *                 /           whyql:otp:resends:ip:{ip}
 * EXPIRE runs only when the counter is created (count == 1) so later
 * increments never extend the lock window — same contract as the Redis store.
 * INCR on a missing key receives the platform's default 24h expiry, but the
 * immediately-following EXPIRE tightens it before any real window opens.</p>
 *
 * <p>No {@link RedisKeySpace} mapping on this plane: Cacheify isolates per
 * database.</p>
 */
@Repository
@ConditionalOnProperty(name = "cacheify.transport", havingValue = "http")
public class HttpRateLimiter implements RateLimiter {

  private static final long ATTEMPT_TTL_SECONDS = Duration.ofMinutes(5).toSeconds();
  private static final long RESEND_TTL_SECONDS = Duration.ofHours(1).toSeconds();

  private final CacheifyHttpSupport cacheify;

  public HttpRateLimiter(RestTemplate cacheifyRestTemplate,
                         @Value("${cacheify.base-url}") String baseUrl,
                         @Value("${cacheify.database-id}") String dbId,
                         @Value("${cacheify.api-key}") String apiKey) {
    this.cacheify = new CacheifyHttpSupport(cacheifyRestTemplate, baseUrl, dbId, apiKey);
  }

  @Override
  public int attempts(String email) {
    return intValue(cacheify.command("GET", List.of(attemptsKey(email))));
  }

  @Override
  public int recordAttempt(String email) {
    return incrementWithTtl(attemptsKey(email), ATTEMPT_TTL_SECONDS);
  }

  @Override
  public void resetAttempts(String email) {
    cacheify.command("DEL", List.of(attemptsKey(email)));
  }

  @Override
  public boolean canResend(String email, String ip) {
    return intValue(cacheify.command("GET", List.of(resendEmailKey(email)))) < 3
        && intValue(cacheify.command("GET", List.of(resendIpKey(ip)))) < 3;
  }

  @Override
  public void recordResend(String email, String ip) {
    incrementWithTtl(resendEmailKey(email), RESEND_TTL_SECONDS);
    incrementWithTtl(resendIpKey(ip), RESEND_TTL_SECONDS);
  }

  private int incrementWithTtl(String key, long ttlSeconds) {
    Long count = numberOf(cacheify.command("INCR", List.of(key)));
    if (count == 1) {
      cacheify.command("EXPIRE", List.of(key, ttlSeconds));
    }
    return count.intValue();
  }

  private static Long numberOf(Object result) {
    if (result instanceof Number n) {
      return n.longValue();
    }
    return result == null ? 0L : Long.parseLong(String.valueOf(result));
  }

  private static int intValue(Object result) {
    return numberOf(result).intValue();
  }

  private static String attemptsKey(String email) {
    return "whyql:otp:attempts:" + email.toLowerCase();
  }

  private static String resendEmailKey(String email) {
    return "whyql:otp:resends:email:" + email.toLowerCase();
  }

  private static String resendIpKey(String ip) {
    return "whyql:otp:resends:ip:" + ip;
  }
}
