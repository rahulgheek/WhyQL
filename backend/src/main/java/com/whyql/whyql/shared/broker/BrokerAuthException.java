package com.whyql.whyql.shared.broker;

/** 401 from the broker: the API key or a consumer session token was rejected. */
public final class BrokerAuthException extends BrokerException {

  public BrokerAuthException(String code, String message) {
    super(401, code, message);
  }
}
