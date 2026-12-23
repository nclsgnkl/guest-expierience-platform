package de.gxp.modules.transit.control;

import java.io.Closeable;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.Reader;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Map;

/**
 * A GTFS table, one record at a time, columns found by the header line. A field
 * becomes a string only when asked for: {@code stop_times} has tens of millions
 * of rows.
 */
final class Csv implements Closeable {

    private final Reader in;
    private final char[] buffer = new char[1 << 16];
    private int position;
    private int filled;

    private final char[] record;
    private final int[] ends;
    private int length;
    private int fields;

    private final Map<String, Integer> columns = new HashMap<>();

    /** @param maxRecordLength characters a record may take, separators included */
    Csv(InputStream stream, int maxRecordLength) throws IOException {
        in = new InputStreamReader(stream, StandardCharsets.UTF_8);
        record = new char[maxRecordLength];
        ends = new int[maxRecordLength + 1];
        if (peek() == '\uFEFF') {
            position++;
        }
        if (next()) {
            for (int i = 0; i < fields; i++) {
                columns.putIfAbsent(get(i), i);
            }
        }
    }

    /** -1 when the table has no such column. */
    int column(String name) {
        return columns.getOrDefault(name, -1);
    }

    int require(String name) throws GtfsException {
        int column = column(name);
        if (column < 0) {
            throw new GtfsException("missing column " + name);
        }
        return column;
    }

    /** Advances to the next record; blank lines do not count. */
    boolean next() throws IOException {
        int c = read();
        while (c == '\n' || c == '\r') {
            c = read();
        }
        if (c < 0) {
            return false;
        }
        length = 0;
        fields = 0;
        boolean quoted = false;
        boolean fieldStart = true;
        for (int consumed = 1; c >= 0; consumed++, c = read()) {
            if (!quoted && c == '\n') {
                break;
            }
            if (consumed > record.length) {
                throw new GtfsException("line too long");
            }
            if (quoted) {
                if (c != '"') {
                    record[length++] = (char) c;
                } else if (peek() == '"') {
                    position++;
                    record[length++] = '"';
                } else {
                    quoted = false;
                }
            } else if (c == ',') {
                ends[fields++] = length;
                fieldStart = true;
                continue;
            } else if (c == '"' && fieldStart) {
                quoted = true;
            } else if (c != '\r') {
                record[length++] = (char) c;
            }
            fieldStart = false;
        }
        if (quoted) {
            throw new GtfsException("unterminated quote");
        }
        ends[fields++] = length;
        return true;
    }

    /** The stripped value; empty for a missing column or a short record. */
    String get(int column) {
        if (column < 0 || column >= fields) {
            return "";
        }
        int start = column == 0 ? 0 : ends[column - 1];
        return new String(record, start, ends[column] - start).strip();
    }

    private int read() throws IOException {
        int c = peek();
        if (c >= 0) {
            position++;
        }
        return c;
    }

    private int peek() throws IOException {
        while (position >= filled) {
            int count = in.read(buffer);
            if (count < 0) {
                return -1;
            }
            position = 0;
            filled = count;
        }
        return buffer[position];
    }

    @Override
    public void close() throws IOException {
        in.close();
    }
}
