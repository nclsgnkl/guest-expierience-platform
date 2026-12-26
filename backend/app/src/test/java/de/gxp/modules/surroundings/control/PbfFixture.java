package de.gxp.modules.surroundings.control;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.ByteBuffer;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.zip.DeflaterOutputStream;

import com.google.protobuf.CodedOutputStream;

/** Writes small files of OpenStreetMap data, each kind of element in a block of its own. */
final class PbfFixture {

    /** @param type 0 a node, 1 a way, 2 a relation */
    record Member(int type, long id, String role) {
    }

    interface Writer {
        void write(CodedOutputStream out) throws IOException;
    }

    private record Node(long id, double lat, double lon, String[] tags) {
    }

    private final List<Node> nodes = new ArrayList<>();
    private final List<byte[]> ways = new ArrayList<>();
    private final List<byte[]> relations = new ArrayList<>();
    private final Map<String, Integer> texts = new LinkedHashMap<>(Map.of("", 0));
    private boolean dense = true;
    private boolean packed = true;
    private String feature = "DenseNodes";

    PbfFixture node(long id, double lat, double lon, String... tags) {
        nodes.add(new Node(id, lat, lon, tags));
        return this;
    }

    PbfFixture way(long id, List<Long> refs, String... tags) {
        ways.add(message(out -> {
            out.writeInt64(1, id);
            tags(out, tags);
            out.writeByteArray(8, differences(refs));
        }));
        return this;
    }

    PbfFixture relation(long id, List<Member> members, String... tags) {
        relations.add(message(out -> {
            out.writeInt64(1, id);
            tags(out, tags);
            out.writeByteArray(8, message(roles -> {
                for (Member member : members) {
                    roles.writeInt32NoTag(text(member.role()));
                }
            }));
            out.writeByteArray(9, differences(members.stream().map(Member::id).toList()));
            out.writeByteArray(10, message(types -> {
                for (Member member : members) {
                    types.writeInt32NoTag(member.type());
                }
            }));
        }));
        return this;
    }

    /** Each node as an element of its own, and nothing compressed: allowed, but rare. */
    PbfFixture plain() {
        dense = false;
        packed = false;
        return this;
    }

    PbfFixture feature(String required) {
        feature = required;
        return this;
    }

    byte[] file() {
        List<byte[]> elements = nodes.stream().map(this::plainNode).toList();
        byte[] denseNodes = denseNodes();
        ByteArrayOutputStream file = new ByteArrayOutputStream();
        file.writeBytes(block("OSMHeader", message(out -> {
            out.writeString(4, "OsmSchema-V0.6");
            out.writeString(4, feature);
            out.writeString(16, "test");
        }), packed));
        file.writeBytes(data(dense ? message(out -> out.writeByteArray(2, denseNodes)) : group(1, elements)));
        file.writeBytes(data(group(3, ways)));
        file.writeBytes(data(group(4, relations)));
        return file.toByteArray();
    }

    private static byte[] group(int field, List<byte[]> elements) {
        return message(out -> {
            for (byte[] element : elements) {
                out.writeByteArray(field, element);
            }
        });
    }

    private byte[] data(byte[] group) {
        return block("OSMData", message(out -> {
            out.writeByteArray(1, message(table -> {
                for (String text : texts.keySet()) {
                    table.writeString(1, text);
                }
            }));
            out.writeByteArray(2, group);
        }), packed);
    }

    static byte[] block(String type, byte[] content, boolean packed) {
        byte[] blob = message(out -> {
            if (packed) {
                ByteArrayOutputStream zlib = new ByteArrayOutputStream();
                try (DeflaterOutputStream deflater = new DeflaterOutputStream(zlib)) {
                    deflater.write(content);
                }
                out.writeInt32(2, content.length);
                out.writeByteArray(3, zlib.toByteArray());
            } else {
                out.writeByteArray(1, content);
            }
        });
        return framed(type, blob, blob.length);
    }

    /** @param announced as the length of the content */
    static byte[] framed(String type, byte[] blob, int announced) {
        byte[] header = message(out -> {
            out.writeString(1, type);
            out.writeInt32(3, announced);
        });
        return ByteBuffer.allocate(4 + header.length + blob.length).putInt(header.length).put(header).put(blob)
                .array();
    }

    static byte[] unpacksTo(int announced, byte[] content) {
        return message(out -> {
            ByteArrayOutputStream zlib = new ByteArrayOutputStream();
            try (DeflaterOutputStream deflater = new DeflaterOutputStream(zlib)) {
                deflater.write(content);
            }
            out.writeInt32(2, announced);
            out.writeByteArray(3, zlib.toByteArray());
        });
    }

    private byte[] plainNode(Node node) {
        return message(out -> {
            out.writeSInt64(1, node.id());
            tags(out, node.tags());
            out.writeSInt64(8, Math.round(node.lat() * 1e7));
            out.writeSInt64(9, Math.round(node.lon() * 1e7));
        });
    }

    private byte[] denseNodes() {
        return message(out -> {
            out.writeByteArray(1, differences(nodes.stream().map(Node::id).toList()));
            out.writeByteArray(8, differences(nodes.stream().map(node -> Math.round(node.lat() * 1e7)).toList()));
            out.writeByteArray(9, differences(nodes.stream().map(node -> Math.round(node.lon() * 1e7)).toList()));
            out.writeByteArray(10, message(pairs -> {
                for (Node node : nodes) {
                    for (String text : node.tags()) {
                        pairs.writeInt32NoTag(text(text));
                    }
                    pairs.writeInt32NoTag(0);
                }
            }));
        });
    }

    private void tags(CodedOutputStream out, String[] tags) throws IOException {
        for (int field = 2; field <= 3; field++) {
            int first = field - 2;
            out.writeByteArray(field, message(list -> {
                for (int i = first; i < tags.length; i += 2) {
                    list.writeInt32NoTag(text(tags[i]));
                }
            }));
        }
    }

    private int text(String text) {
        return texts.computeIfAbsent(text, key -> texts.size());
    }

    private static byte[] differences(List<Long> values) {
        return message(out -> {
            long before = 0;
            for (long value : values) {
                out.writeSInt64NoTag(value - before);
                before = value;
            }
        });
    }

    static byte[] message(Writer writer) {
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        try {
            CodedOutputStream out = CodedOutputStream.newInstance(bytes);
            writer.write(out);
            out.flush();
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
        return bytes.toByteArray();
    }
}
