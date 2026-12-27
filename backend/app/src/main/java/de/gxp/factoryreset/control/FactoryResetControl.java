package de.gxp.factoryreset.control;

import java.nio.file.Path;

import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.flywaydb.core.Flyway;

import io.quarkus.runtime.StartupEvent;
import jakarta.annotation.Priority;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.enterprise.event.Observes;

/** Control: carries out a requested reset to factory settings when the box starts. */
@ApplicationScoped
public class FactoryResetControl {

    private final FactoryReset reset;

    FactoryResetControl(Flyway flyway,
            @ConfigProperty(name = "quarkus.datasource.jdbc.url") String url,
            @ConfigProperty(name = "quarkus.datasource.username") String username,
            @ConfigProperty(name = "quarkus.datasource.password") String password) {
        this.reset = new FactoryReset(flyway.getConfiguration(), url, username, password,
                Path.of(System.getProperty("java.io.tmpdir")), FactoryReset.LOCK_TIMEOUT);
    }

    /**
     * After the migrations and before everything else that starts: the scheduler (priority 0), the
     * first account, the modules. None of them may write while the tables are exchanged.
     */
    void onStart(@Observes @Priority(Integer.MIN_VALUE) StartupEvent event) {
        reset.runIfRequested();
    }
}
