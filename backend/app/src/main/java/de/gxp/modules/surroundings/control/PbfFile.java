package de.gxp.modules.surroundings.control;

import java.io.EOFException;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.channels.FileChannel;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.zip.DataFormatException;
import java.util.zip.Inflater;

import com.google.protobuf.CodedInputStream;
import com.google.protobuf.InvalidProtocolBufferException;

/**
 * Reads OpenStreetMap data in the PBF format
 * (https://wiki.openstreetmap.org/wiki/PBF_Format), one packed block at a time.
 * The file comes from outside: whatever it claims is checked before it takes memory.
 */
final class PbfFile {

    enum Kind {
        NODES, WAYS, RELATIONS;

        private int bit() {
            return 1 << ordinal();
        }
    }

    /** Receives the elements of one kind. All but the numbers is only valid during the call. */
    interface Elements {

        /** Degrees times ten million, as OpenStreetMap stores them. */
        default void node(long id, int lat, int lon, Tags tags) throws LoadException {
        }

        default void way(long id, Tags tags, Longs nodes) throws LoadException {
        }

        default void relation(long id, Tags tags, Members members) throws LoadException {
        }
    }

    /** A list that is used again for every element. */
    static final class Longs {
        long[] values = new long[64];
        int size;

        private void add(long value) throws InvalidProtocolBufferException {
            if (size == MAX_PARTS) {
                throw broken("element too large");
            }
            if (size == values.length) {
                values = Arrays.copyOf(values, size * 2);
            }
            values[size++] = value;
        }

        long[] copy() {
            return Arrays.copyOf(values, size);
        }
    }

    /** The members of a relation, side by side. */
    final class Members {
        final Longs ids = new Longs();
        private final Longs types = new Longs();
        private final Longs roles = new Longs();

        boolean isWay(int member) {
            return types.values[member] == 1;
        }

        boolean isNode(int member) {
            return types.values[member] == 0;
        }

        String role(int member) throws LoadException {
            return text((int) roles.values[member]);
        }
    }

    /** The tags of an element. Most are of no interest, so that no text is made of them. */
    final class Tags {
        private final Longs keys = new Longs();
        private final Longs values = new Longs();

        /** Has a name and one of the keys this file is read for. */
        boolean promising() throws LoadException {
            int seen = 0;
            for (int i = 0; i < keys.size; i++) {
                seen |= meaning((int) keys.values[i]);
            }
            return (seen & ~OTHER) == (NAME | WANTED);
        }

        Map<String, String> all() throws LoadException {
            Map<String, String> all = new LinkedHashMap<>();
            for (int i = 0; i < keys.size; i++) {
                all.put(text((int) keys.values[i]), text((int) values.values[i]));
            }
            return all;
        }
    }

    /** Both as the format demands. */
    private static final int MAX_HEADER_BYTES = 64 << 10;
    private static final int MAX_BLOCK_BYTES = 32 << 20;
    /** Of 8,000 elements each; a region has at most some ten thousand. */
    private static final int MAX_BLOCKS = 300_000;
    private static final int MAX_TEXTS = 1_000_000;
    /** Tags, nodes or members of one element; the largest relations have 32,000. */
    private static final int MAX_PARTS = 100_000;
    private static final Set<String> FEATURES = Set.of("OsmSchema-V0.6", "DenseNodes");

    private static final byte NAME = 1;
    private static final byte WANTED = 2;
    private static final byte OTHER = 4;

    /** One packed block; what is in it shows when it is first unpacked. */
    private static final class Block {
        private final long offset;
        private final int length;
        private int kinds = -1;

        private Block(long offset, int length) {
            this.offset = offset;
            this.length = length;
        }
    }

    private record Slice(int start, int length) {
    }

    private final FileChannel file;
    private final Set<String> wanted;
    private final List<Block> blocks = new ArrayList<>();

    private byte[] packed = new byte[1 << 16];
    private byte[] data = new byte[1 << 20];

    // of the block being read
    private int[] textStarts = new int[1 << 12];
    private String[] texts;
    private byte[] meanings;
    private int textCount;

    private final Tags tags = new Tags();
    private final Longs nodes = new Longs();
    private final Members members = new Members();

    /** @param wanted the keys that make an element {@link Tags#promising() promising} */
    PbfFile(FileChannel file, Set<String> wanted) throws LoadException, IOException {
        this.file = file;
        this.wanted = wanted;
        try {
            findBlocks();
        } catch (InvalidProtocolBufferException | DataFormatException | EOFException e) {
            throw LoadException.invalid("broken extract");
        }
    }

    private void findBlocks() throws LoadException, IOException, DataFormatException {
        long size = file.size();
        long offset = 0;
        while (offset < size) {
            fill(offset, Integer.BYTES);
            int length = ByteBuffer.wrap(packed).getInt();
            if (length <= 0 || length > MAX_HEADER_BYTES) {
                throw broken("block header");
            }
            fill(offset + Integer.BYTES, length);
            CodedInputStream in = CodedInputStream.newInstance(packed, 0, length);
            String type = "";
            int dataLength = -1;
            for (int tag; (tag = in.readTag()) != 0;) {
                switch (tag) {
                    case 1 << 3 | 2 -> type = in.readString();
                    case 3 << 3 -> dataLength = in.readInt32();
                    default -> in.skipField(tag);
                }
            }
            offset += Integer.BYTES + length;
            if (dataLength < 0 || dataLength > MAX_BLOCK_BYTES || dataLength > size - offset) {
                throw broken("block length");
            }
            Block block = new Block(offset, dataLength);
            if (offset == Integer.BYTES + length) {
                if (!type.equals("OSMHeader")) {
                    throw broken("no header");
                }
                requireKnownFeatures(unpack(block));
            } else if (type.equals("OSMData")) {
                blocks.add(block);
                if (blocks.size() > MAX_BLOCKS) {
                    throw broken("too many blocks");
                }
            }
            offset += dataLength;
        }
    }

    private void requireKnownFeatures(int length) throws LoadException, IOException {
        CodedInputStream in = CodedInputStream.newInstance(data, 0, length);
        for (int tag; (tag = in.readTag()) != 0;) {
            if (tag != (4 << 3 | 2)) {
                in.skipField(tag);
            } else if (!FEATURES.contains(in.readString())) {
                throw LoadException.invalid("extract of an unknown kind");
            }
        }
    }

    /** Hands over all elements of the kind. Blocks without any are unpacked only the first time. */
    void read(Kind kind, Elements elements) throws LoadException, IOException, InterruptedException {
        try {
            for (Block block : blocks) {
                if (Thread.interrupted()) {
                    throw new InterruptedException();
                }
                if ((block.kinds & kind.bit()) != 0) {
                    block.kinds = read(unpack(block), kind, elements);
                }
            }
        } catch (InvalidProtocolBufferException | DataFormatException | EOFException e) {
            throw LoadException.invalid("broken extract");
        }
    }

    private void fill(long offset, int length) throws IOException {
        if (packed.length < length) {
            packed = new byte[length];
        }
        ByteBuffer buffer = ByteBuffer.wrap(packed, 0, length);
        while (buffer.hasRemaining()) {
            if (file.read(buffer, offset + buffer.position()) < 0) {
                throw new EOFException();
            }
        }
    }

    /** Into {@link #data}. */
    private int unpack(Block block) throws IOException, DataFormatException {
        fill(block.offset, block.length);
        CodedInputStream in = CodedInputStream.newInstance(packed, 0, block.length);
        Slice raw = null;
        Slice zlib = null;
        int size = -1;
        for (int tag; (tag = in.readTag()) != 0;) {
            switch (tag) {
                case 1 << 3 | 2 -> raw = slice(in, 0);
                case 2 << 3 -> size = in.readInt32();
                case 3 << 3 | 2 -> zlib = slice(in, 0);
                default -> in.skipField(tag);
            }
        }
        if (raw != null) {
            size = raw.length();
        }
        if (size < 0 || size > MAX_BLOCK_BYTES || raw == null && zlib == null) {
            throw broken("block");
        }
        if (data.length < size) {
            data = new byte[size];
        }
        if (raw != null) {
            System.arraycopy(packed, raw.start(), data, 0, size);
            return size;
        }
        Inflater inflater = new Inflater();
        try {
            inflater.setInput(packed, zlib.start(), zlib.length());
            int unpacked = 0;
            while (unpacked < size) {
                int read = inflater.inflate(data, unpacked, size - unpacked);
                if (read == 0) {
                    throw broken("block shorter than announced");
                }
                unpacked += read;
            }
            if (!inflater.finished() && inflater.inflate(new byte[1]) > 0) {
                throw broken("block longer than announced");
            }
        } finally {
            inflater.end();
        }
        return size;
    }

    /** @return the kinds in the block */
    private int read(int length, Kind wantedKind, Elements elements) throws LoadException, IOException {
        CodedInputStream in = CodedInputStream.newInstance(data, 0, length);
        Slice table = new Slice(0, 0);
        List<Slice> groups = new ArrayList<>();
        long granularity = 100;
        long latOffset = 0;
        long lonOffset = 0;
        for (int tag; (tag = in.readTag()) != 0;) {
            switch (tag) {
                case 1 << 3 | 2 -> table = slice(in, 0);
                case 2 << 3 | 2 -> groups.add(slice(in, 0));
                case 17 << 3 -> granularity = in.readInt32();
                case 19 << 3 -> latOffset = in.readInt64();
                case 20 << 3 -> lonOffset = in.readInt64();
                default -> in.skipField(tag);
            }
        }
        readTexts(table);
        int kinds = 0;
        for (Slice group : groups) {
            CodedInputStream elementsIn = stream(group);
            for (int tag; (tag = elementsIn.readTag()) != 0;) {
                Kind kind = switch (tag) {
                    case 1 << 3 | 2, 2 << 3 | 2 -> Kind.NODES;
                    case 3 << 3 | 2 -> Kind.WAYS;
                    case 4 << 3 | 2 -> Kind.RELATIONS;
                    default -> null;
                };
                if (kind == null) {
                    elementsIn.skipField(tag);
                    continue;
                }
                kinds |= kind.bit();
                Slice element = slice(elementsIn, group.start());
                if (kind != wantedKind) {
                    continue;
                }
                switch (tag >>> 3) {
                    case 1 -> node(element, new Grid(granularity, latOffset, lonOffset), elements);
                    case 2 -> denseNodes(element, new Grid(granularity, latOffset, lonOffset), elements);
                    case 3 -> way(element, elements);
                    default -> relation(element, elements);
                }
            }
        }
        return kinds;
    }

    /** How the block writes positions: in steps from an offset, in billionths of a degree. */
    private record Grid(long step, long latOffset, long lonOffset) {

        void node(long id, long lat, long lon, Tags tags, Elements elements) throws LoadException {
            long north = (latOffset + step * lat) / 100;
            long east = (lonOffset + step * lon) / 100;
            if (Math.abs(north) <= 900_000_000L && Math.abs(east) <= 1_800_000_000L) {
                elements.node(id, (int) north, (int) east, tags);
            }
        }
    }

    private void node(Slice slice, Grid grid, Elements elements) throws LoadException, IOException {
        CodedInputStream in = stream(slice);
        long id = 0;
        long lat = 0;
        long lon = 0;
        clearTags();
        for (int tag; (tag = in.readTag()) != 0;) {
            switch (tag) {
                case 1 << 3 -> id = in.readSInt64();
                case 2 << 3 | 2 -> numbers(in, slice, tags.keys);
                case 3 << 3 | 2 -> numbers(in, slice, tags.values);
                case 8 << 3 -> lat = in.readSInt64();
                case 9 << 3 -> lon = in.readSInt64();
                default -> in.skipField(tag);
            }
        }
        requirePairs(tags.keys, tags.values);
        grid.node(id, lat, lon, tags, elements);
    }

    private void denseNodes(Slice slice, Grid grid, Elements elements) throws LoadException, IOException {
        CodedInputStream in = stream(slice);
        Slice none = new Slice(slice.start(), 0);
        Slice ids = none;
        Slice lats = none;
        Slice lons = none;
        Slice pairs = none;
        for (int tag; (tag = in.readTag()) != 0;) {
            switch (tag) {
                case 1 << 3 | 2 -> ids = slice(in, slice.start());
                case 8 << 3 | 2 -> lats = slice(in, slice.start());
                case 9 << 3 | 2 -> lons = slice(in, slice.start());
                case 10 << 3 | 2 -> pairs = slice(in, slice.start());
                default -> in.skipField(tag);
            }
        }
        CodedInputStream idsIn = stream(ids);
        CodedInputStream latsIn = stream(lats);
        CodedInputStream lonsIn = stream(lons);
        CodedInputStream pairsIn = stream(pairs);
        boolean tagged = pairs.length() > 0;
        long id = 0;
        long lat = 0;
        long lon = 0;
        while (!idsIn.isAtEnd()) {
            id += idsIn.readSInt64();
            lat += latsIn.readSInt64();
            lon += lonsIn.readSInt64();
            clearTags();
            for (int key; tagged && (key = pairsIn.readInt32()) != 0;) {
                tags.keys.add(key);
                tags.values.add(pairsIn.readInt32());
            }
            grid.node(id, lat, lon, tags, elements);
        }
    }

    private void way(Slice slice, Elements elements) throws LoadException, IOException {
        CodedInputStream in = stream(slice);
        long id = 0;
        clearTags();
        nodes.size = 0;
        for (int tag; (tag = in.readTag()) != 0;) {
            switch (tag) {
                case 1 << 3 -> id = in.readInt64();
                case 2 << 3 | 2 -> numbers(in, slice, tags.keys);
                case 3 << 3 | 2 -> numbers(in, slice, tags.values);
                case 8 << 3 | 2 -> differences(in, slice, nodes);
                default -> in.skipField(tag);
            }
        }
        requirePairs(tags.keys, tags.values);
        elements.way(id, tags, nodes);
    }

    private void relation(Slice slice, Elements elements) throws LoadException, IOException {
        CodedInputStream in = stream(slice);
        long id = 0;
        clearTags();
        members.ids.size = 0;
        members.types.size = 0;
        members.roles.size = 0;
        for (int tag; (tag = in.readTag()) != 0;) {
            switch (tag) {
                case 1 << 3 -> id = in.readInt64();
                case 2 << 3 | 2 -> numbers(in, slice, tags.keys);
                case 3 << 3 | 2 -> numbers(in, slice, tags.values);
                case 8 << 3 | 2 -> numbers(in, slice, members.roles);
                case 9 << 3 | 2 -> differences(in, slice, members.ids);
                case 10 << 3 | 2 -> numbers(in, slice, members.types);
                default -> in.skipField(tag);
            }
        }
        requirePairs(tags.keys, tags.values);
        requirePairs(members.ids, members.types);
        requirePairs(members.ids, members.roles);
        elements.relation(id, tags, members);
    }

    private void clearTags() {
        tags.keys.size = 0;
        tags.values.size = 0;
    }

    private static void requirePairs(Longs one, Longs other) throws InvalidProtocolBufferException {
        if (one.size != other.size) {
            throw broken("lists of different length");
        }
    }

    private void numbers(CodedInputStream in, Slice within, Longs into) throws IOException {
        CodedInputStream numbers = stream(slice(in, within.start()));
        while (!numbers.isAtEnd()) {
            into.add(numbers.readInt32());
        }
    }

    /** Each number is written as the difference to the one before. */
    private void differences(CodedInputStream in, Slice within, Longs into) throws IOException {
        CodedInputStream numbers = stream(slice(in, within.start()));
        for (long value = 0; !numbers.isAtEnd();) {
            value += numbers.readSInt64();
            into.add(value);
        }
    }

    /** @param start of the stream in its array */
    private static Slice slice(CodedInputStream in, int start) throws IOException {
        int length = in.readRawVarint32();
        Slice slice = new Slice(start + in.getTotalBytesRead(), length);
        // refuses a length below zero or past the end
        in.skipRawBytes(length);
        return slice;
    }

    private CodedInputStream stream(Slice slice) {
        return CodedInputStream.newInstance(data, slice.start(), slice.length());
    }

    private void readTexts(Slice table) throws IOException {
        CodedInputStream in = stream(table);
        textCount = 0;
        for (int tag; (tag = in.readTag()) != 0;) {
            if (tag != (1 << 3 | 2)) {
                in.skipField(tag);
                continue;
            }
            if (textCount == MAX_TEXTS) {
                throw broken("too many texts");
            }
            if (textStarts.length < 2 * textCount + 2) {
                textStarts = Arrays.copyOf(textStarts, textStarts.length * 2);
            }
            Slice text = slice(in, table.start());
            textStarts[2 * textCount] = text.start();
            textStarts[2 * textCount + 1] = text.length();
            textCount++;
        }
        texts = new String[textCount];
        meanings = new byte[textCount];
    }

    private String text(int index) throws LoadException {
        if (index < 0 || index >= textCount) {
            throw LoadException.invalid("broken extract");
        }
        String text = texts[index];
        if (text == null) {
            text = new String(data, textStarts[2 * index], textStarts[2 * index + 1], StandardCharsets.UTF_8);
            texts[index] = text;
        }
        return text;
    }

    private byte meaning(int key) throws LoadException {
        String text = text(key);
        if (meanings[key] == 0) {
            meanings[key] = text.equals("name") ? NAME : wanted.contains(text) ? WANTED : OTHER;
        }
        return meanings[key];
    }

    private static InvalidProtocolBufferException broken(String reason) {
        return new InvalidProtocolBufferException(reason);
    }
}
