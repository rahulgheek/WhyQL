package com.whyql.whyql.auth.store;

import java.util.Base64;
import java.util.Optional;
import java.util.UUID;

/**
 * Rotating, revocable refresh tokens. The presented token is hashed (SHA-256 over the
 * token bytes) and used as the Redis key, mapped to the owning user ID with a TTL.
 * Consume = read-and-delete; rotation deletes the old token and creates a new one.
 */
public interface RefreshTokenStore {

  /**
   * Token format shared by both transports: 96+ bytes of URL-safe entropy built
   * from two random UUID-v4s, no padding. Store code and tests rely on this
   * shape only for length/uniqueness, never for semantic content.
   */
  static String newOpaqueToken() {
    return Base64.getUrlEncoder().withoutPadding().encodeToString(UUID.randomUUID().toString().getBytes())
        + Base64.getUrlEncoder().withoutPadding().encodeToString(UUID.randomUUID().toString().getBytes());
  }

  /** Store a newly issued refresh token, return the plain token handed to the client. */
  String create(String userId);

  /** Consume a refresh token: return the owning user ID and remove the token. */
  Optional<String> consume(String plainToken);

  /** Revoke a refresh token (best effort, used by logout). */
  void revoke(String plainToken);
}
