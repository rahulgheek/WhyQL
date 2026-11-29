package com.whyql.whyql.shared.config;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;

import org.springframework.beans.factory.config.BeanPostProcessor;
import org.springframework.boot.jdbc.autoconfigure.DataSourceProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.io.ClassPathResource;

/**
 * Adds the bundled Aiven project CA to the application's PostgreSQL JDBC URL.
 *
 * <p>The PostgreSQL driver requires {@code sslrootcert} to be a filesystem path,
 * but the CA ships inside the jar at {@code certificate/pgvector_ca.pem}. The
 * certificate is therefore materialized once into the JVM temp directory and
 * appended before Hikari opens its first connection. URLs that already name an
 * {@code sslrootcert} are left untouched, as are non-PostgreSQL URLs (tests and
 * local profiles).
 */
@Configuration(proxyBeanMethods = false)
public class PostgresTlsConfig {

  private static final String CA_RESOURCE = "certificate/pgvector_ca.pem";
  private static final String CA_FILE_NAME = "whyql-pgvector-ca.pem";

  /**
   * Static so the post-processor is registered without instantiating this
   * configuration class early. The configuration-properties binder runs at
   * {@code PriorityOrdered} precedence, so the URL is already bound here.
   */
  @Bean
  static BeanPostProcessor postgresSslRootCertCustomizer() {
    return new BeanPostProcessor() {
      @Override
      public Object postProcessBeforeInitialization(Object bean, String beanName) {
        if (bean instanceof DataSourceProperties properties) {
          properties.setUrl(withSslRootCert(properties.getUrl()));
        }
        return bean;
      }
    };
  }

  static String withSslRootCert(String url) {
    if (url == null || !url.startsWith("jdbc:postgresql:") || url.contains("sslrootcert=")) {
      return url;
    }
    String separator = url.contains("?") ? "&" : "?";
    return url + separator + "sslrootcert=" + caPath();
  }

  private static String caPath() {
    try {
      Path target = Path.of(System.getProperty("java.io.tmpdir"), CA_FILE_NAME);
      byte[] pem = new ClassPathResource(CA_RESOURCE).getContentAsByteArray();
      Files.write(target, pem,
          StandardOpenOption.CREATE,
          StandardOpenOption.TRUNCATE_EXISTING,
          StandardOpenOption.WRITE);
      target.toFile().deleteOnExit();
      // The PostgreSQL JDBC URL parser accepts forward slashes on every OS;
      // backslashes in a Windows temp path would be read as escapes.
      return target.toAbsolutePath().toString().replace('\\', '/');
    } catch (IOException ex) {
      throw new UncheckedIOException("Cannot materialize " + CA_RESOURCE, ex);
    }
  }
}
