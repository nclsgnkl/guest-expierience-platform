package de.gxp.modules.surroundings.control;

import java.io.BufferedOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.net.http.HttpClient;
import java.nio.file.DirectoryStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.TreeMap;
import java.util.regex.Pattern;

import org.jboss.logging.Logger;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

/** Loads the map of an area: only its tiles, out of the newest worldwide build of Protomaps. */
final class MapImport {

    /**
     * @param bytes     of all tiles, at the most
     * @param tiles     asked for, at the most
     * @param freeBytes disk space that must be free before asking: the tiles lie in a file,
     *                  then in the database beside the old ones and in its log
     * @param timeout   for all requests
     */
    record Limits(long bytes, int tiles, long freeBytes, Duration timeout) {

        static final Limits DEFAULT = new Limits(500L << 20, 150_000, 2L << 30, Duration.ofMinutes(30));
    }

    private static final Logger LOG = Logger.getLogger(MapImport.class);

    private static final int MAX_LIST_BYTES = 2 << 20;
    private static final Pattern BUILD = Pattern.compile("\\d{8}\\.pmtiles");
    /** Of the layers and their attributes, which the kiosk's style is made for. */
    private static final String SCHEMA = "4.";
    private static final String TEMP_PREFIX = "gxp-map-";
    /** Older than any run may take: left behind by one that was killed. */
    private static final Duration ORPHANED_AFTER = Duration.ofHours(2);

    private final AreaStore store;
    private final ObjectMapper mapper;
    private final String buildsUrl;
    private final String mapUrl;
    private final String userAgent;
    private final Limits limits;

    /**
     * @param buildsUrl the list of builds
     * @param mapUrl    what comes before the name of a build
     */
    MapImport(AreaStore store, ObjectMapper mapper, String buildsUrl, String mapUrl, String userAgent,
            Limits limits) {
        this.store = store;
        this.mapper = mapper;
        this.buildsUrl = buildsUrl;
        this.mapUrl = mapUrl;
        this.userAgent = userAgent;
        this.limits = limits;
    }

    /** Replaces the stored map, unless it is this build's of this area already. */
    void load(MapArea area) throws LoadException, IOException, InterruptedException {
        List<Tile> tiles = area.tiles(limits.tiles());
        try (AreaDownload download = new AreaDownload(userAgent, limits.timeout(),
                HttpClient.Redirect.NORMAL)) {
            String build = newestBuild(download.whole(buildsUrl, MAX_LIST_BYTES));
            if (store.holds(AreaPart.MAP, area, build)) {
                store.unchanged(AreaPart.MAP);
                LOG.info("Map is up to date");
                return;
            }
            removeOrphans();
            Path file = Files.createTempFile(TEMP_PREFIX, ".tiles");
            try {
                if (Files.getFileStore(file).getUsableSpace() < limits.freeBytes()) {
                    throw new LoadException(LoadException.INSUFFICIENT_SPACE, "not enough free disk space");
                }
                TileFile loaded = fetch(download.archive(mapUrl + build), tiles, file);
                store.replaceMap(area, build, loaded);
                LOG.infof("Map loaded: %d tiles", loaded.tiles().size());
            } finally {
                Files.deleteIfExists(file);
            }
        }
    }

    private String newestBuild(byte[] list) throws LoadException {
        JsonNode builds;
        try {
            builds = mapper.readTree(list);
        } catch (JsonProcessingException e) {
            throw LoadException.invalid("broken list of builds");
        } catch (IOException e) {
            throw LoadException.invalid("unreadable list of builds");
        }
        String newest = null;
        for (JsonNode build : builds) {
            String key = build.path("key").asText();
            // the name goes into the address
            if (BUILD.matcher(key).matches() && build.path("version").asText().startsWith(SCHEMA)
                    && (newest == null || key.compareTo(newest) > 0)) {
                newest = key;
            }
        }
        if (newest == null) {
            throw LoadException.invalid("no usable build");
        }
        return newest;
    }

    private TileFile fetch(AreaDownload.Archive archive, List<Tile> tiles, Path file)
            throws LoadException, IOException, InterruptedException {
        List<Pmtiles.Found> found = new Pmtiles(archive).find(tiles);
        if (found.isEmpty()) {
            throw LoadException.invalid("no tile of the area");
        }
        // equal tiles count each time: each is stored
        if (found.stream().mapToLong(tile -> tile.bytes().length()).sum() > limits.bytes()) {
            throw new LoadException(LoadException.TOO_LARGE, "the area passes the size limit");
        }
        TreeMap<Long, Long> positions = new TreeMap<>();
        long position = 0;
        try (OutputStream out = new BufferedOutputStream(Files.newOutputStream(file), 1 << 16)) {
            for (ByteRange range : ByteRange.join(found.stream().map(Pmtiles.Found::bytes).toList(),
                    Pmtiles.SPARE)) {
                archive.copy(range, out);
                positions.put(range.offset(), position);
                position += range.length();
            }
        }
        List<Pmtiles.Found> inFile = new ArrayList<>(found.size());
        for (Pmtiles.Found tile : found) {
            var range = positions.floorEntry(tile.bytes().offset());
            inFile.add(new Pmtiles.Found(tile.tile(), new ByteRange(
                    range.getValue() + tile.bytes().offset() - range.getKey(), tile.bytes().length())));
        }
        inFile.sort(Comparator.comparingLong(tile -> tile.bytes().offset()));
        return new TileFile(file, inFile);
    }

    private static void removeOrphans() {
        Path directory = Path.of(System.getProperty("java.io.tmpdir"));
        Instant limit = Instant.now().minus(ORPHANED_AFTER);
        try (DirectoryStream<Path> files = Files.newDirectoryStream(directory, TEMP_PREFIX + "*.tiles")) {
            for (Path file : files) {
                if (Files.getLastModifiedTime(file).toInstant().isBefore(limit)) {
                    Files.deleteIfExists(file);
                }
            }
        } catch (IOException e) {
            LOG.warnf("Old downloads not removed: %s", e.getClass().getSimpleName());
        }
    }
}
