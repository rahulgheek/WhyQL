package com.whyql.whyql.shared.broker;

/**
 * Typed failure from the Rust Event Broker HTTP API.
 *
 * <p>The API returns {@code {"error":{"code":"...","message":"..."}}}. We keep
 * the HTTP status and broker code so callers can distinguish retryable
 * transport failures from permission errors and expired consumer sessions.</p>
 */
public class BrokerException extends RuntimeException {

  private final int status;
  private final String code;

  public BrokerException(int status, String code, String message) {
    super(message);
    this.status = status;
    this.code = code == null ? "" : code;
  }

  public BrokerException(int status, String code, String message, Throwable cause) {
    super(message, cause);
    this.status = status;
    this.code = code == null ? "" : code;
  }

  public int status() {
    return status;
  }

  public String code() {
    return code;
  }

  /** Network errors, 429 and 5xx are worth retrying; 4xx are not. */
  public boolean retryable() {
    return status == 0 || status == 429 || status >= 500;
  }

  public boolean authenticationFailure() {
    return status == 401 || status == 403;
  }
}
