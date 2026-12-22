package de.gxp.system;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import org.junit.jupiter.api.Test;

import io.quarkus.narayana.jta.QuarkusTransaction;
import io.quarkus.test.junit.QuarkusTest;
import jakarta.inject.Inject;
import jakarta.persistence.EntityManager;

/**
 * PostgreSQL would quote a rejected row in its error ("Failing row contains
 * ..."), and these errors are logged: {@code logServerErrorDetail=false}.
 */
@QuarkusTest
class DatabaseErrorDetailTest {

    @Inject
    EntityManager entityManager;

    @Test
    void aRejectedWriteDoesNotQuoteTheRowInItsError() {
        RuntimeException failure = assertThrows(RuntimeException.class, () -> QuarkusTransaction.requiringNew()
                .run(() -> entityManager.createNativeQuery("insert into module_content"
                        + " (menu_item_key, schema_version, content) values ('info', 1, cast(:content as jsonb))")
                        // not an object: violates the table's check constraint
                        .setParameter("content", "[\"Geheim-4711\"]")
                        .executeUpdate()));

        StringBuilder messages = new StringBuilder();
        for (Throwable cause = failure; cause != null; cause = cause.getCause()) {
            messages.append(cause.getMessage()).append('\n');
        }
        assertTrue(messages.toString().contains("module_content_content_check"), messages.toString());
        assertFalse(messages.toString().contains("Geheim-4711"), messages.toString());
    }
}
