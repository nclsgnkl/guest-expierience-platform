package de.gxp.modules.transit.control;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Set;
import java.util.stream.Collectors;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

class ArchiveFileTest {

    @TempDir
    Path directory;

    private Set<String> names() throws IOException {
        try (var files = Files.list(directory)) {
            return files.map(file -> file.getFileName().toString()).collect(Collectors.toSet());
        }
    }

    @Test
    void anOpenArchiveHasNoNameAndCanStillBeRead(@TempDir Path source) throws IOException {
        try (ArchiveFile archive = ArchiveFile.create(directory)) {
            try (var out = archive.out()) {
                Files.copy(GtfsFixture.feed().zip(source), out);
            }
            try (GtfsZip zip = archive.open(GtfsZip.Limits.DEFAULT)) {
                assertEquals(Set.of(), names());
                for (int pass = 0; pass < 2; pass++) {
                    try (Csv stops = zip.table("stops.txt")) {
                        assertTrue(stops.next());
                    }
                }
            }
        }
    }

    @Test
    void onlyWhatNobodyIsLoadingAnyMoreIsRemoved() throws IOException {
        Files.createFile(directory.resolve("gxp-timetable-1.zip"));
        Files.createFile(directory.resolve("gxp-gtfs-1.zip"));
        try (ArchiveFile loading = ArchiveFile.create(directory)) {
            ArchiveFile.removeLeftBehind(directory);

            assertEquals(Set.of("gxp-gtfs-1.zip", loading.path().getFileName().toString()), names());
        }
        assertEquals(Set.of("gxp-gtfs-1.zip"), names());
    }
}
