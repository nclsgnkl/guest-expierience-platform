package de.gxp.modulehost.control;

import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.List;

import org.junit.jupiter.api.Test;

import de.gxp.modulespi.ModuleContext;
import de.gxp.modulespi.SectionModule;

/** The host is created at startup, so a throwing constructor is a failed boot. */
class ModuleRegistryTest {

    private static final SectionModule<Object> MODULE = new SectionModule<>() {
        @Override
        public String key() {
            return "doppelt";
        }

        @Override
        public Class<Object> contentClass() {
            return Object.class;
        }

        @Override
        public int schemaVersion() {
            return 1;
        }

        @Override
        public Object guestView(Object content, ModuleContext context) {
            return content;
        }
    };

    @Test
    void twoModulesClaimingOneKeyStopTheStartup() {
        IllegalStateException failure = assertThrows(IllegalStateException.class,
                () -> new ModuleHostControl(List.of(MODULE, MODULE), null, null, null, null, null));
        assertTrue(failure.getMessage().contains("doppelt"), failure.getMessage());
    }
}
