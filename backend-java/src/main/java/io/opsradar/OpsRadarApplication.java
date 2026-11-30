package io.opsradar;

import io.opsradar.config.AppProperties;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.boot.context.properties.EnableConfigurationProperties;

@SpringBootApplication
@EnableConfigurationProperties(AppProperties.class)
public class OpsRadarApplication {

    public static void main(String[] args) {
        SpringApplication.run(OpsRadarApplication.class, args);
    }
}
