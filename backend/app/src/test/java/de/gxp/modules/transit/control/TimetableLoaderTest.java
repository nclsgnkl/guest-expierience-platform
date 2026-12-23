package de.gxp.modules.transit.control;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.List;
import java.util.Optional;
import java.util.concurrent.CopyOnWriteArrayList;

import org.junit.jupiter.api.Test;

class TimetableLoaderTest {

    @Test
    void runningOutOfMemoryIsAFailureLikeAnyOther() {
        List<String> stored = new CopyOnWriteArrayList<>();
        TimetableStore store = new TimetableStore(null, null) {
            @Override
            void failed(String code) {
                stored.add(code);
            }
        };
        TimetableLoader loader = new TimetableLoader(store, Optional.of("http://127.0.0.1:1/latest.zip"), "test");
        try {
            loader.request(() -> {
                throw new OutOfMemoryError("test");
            }, false);
            TransitTables.awaitIdle(loader);

            assertEquals(List.of("import-failed"), stored);
            assertTrue(loader.recentlyFailed());
        } finally {
            loader.close();
        }
    }
}
