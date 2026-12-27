package de.gxp.infrastructure.testsupport;

import java.io.PrintWriter;
import java.io.StringWriter;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.logging.Handler;
import java.util.logging.LogRecord;
import java.util.logging.Logger;

import org.jboss.logmanager.ExtLogRecord;

/**
 * Test-only log capture for tests that assert what is not logged. By default
 * it attaches one JUL handler to the application root category {@code de.gxp}
 * AND to Quarkus' HTTP layer {@code io.quarkus.vertx.http} — the category the
 * forwarded-header parser logs under — so the sweep covers what the feature
 * logs and what the framework logs on the feature's behalf.
 */
public final class LogSweep {

    /** Categories swept — application code plus the HTTP layer that rewrites addresses. */
    public static final List<String> CATEGORIES = List.of("de.gxp", "io.quarkus.vertx.http");

    private final List<LogRecord> records = Collections.synchronizedList(new ArrayList<>());
    private final Handler handler = new Handler() {
        @Override
        public void publish(LogRecord record) {
            records.add(record);
        }

        @Override
        public void flush() {
        }

        @Override
        public void close() {
        }
    };

    private final List<String> categories;

    public LogSweep() {
        this(CATEGORIES);
    }

    /** {@code ""} is the root category, which sees everything. */
    public LogSweep(List<String> categories) {
        this.categories = categories;
    }

    public void start() {
        categories.forEach(category -> Logger.getLogger(category).addHandler(handler));
    }

    public void stop() {
        categories.forEach(category -> Logger.getLogger(category).removeHandler(handler));
    }

    public void clear() {
        records.clear();
    }

    /** Snapshot of everything captured since the last {@link #clear()}. */
    public List<LogRecord> records() {
        return new ArrayList<>(records);
    }

    /** Everything a log file would hold: messages with their parameters filled in, and stack traces. */
    public String fullText() {
        StringWriter out = new StringWriter();
        PrintWriter lines = new PrintWriter(out);
        for (LogRecord record : records()) {
            lines.println(record instanceof ExtLogRecord ext ? ext.getFormattedMessage() : record.getMessage());
            if (record.getThrown() != null) {
                record.getThrown().printStackTrace(lines);
            }
        }
        return out.toString();
    }

    /** Readable form for assertion messages (category + level + message, never a stack trace). */
    public String describe() {
        StringBuilder out = new StringBuilder();
        for (LogRecord record : records()) {
            out.append(record.getLoggerName()).append(' ').append(record.getLevel())
                    .append(": ").append(record.getMessage()).append('\n');
        }
        return out.toString();
    }
}
