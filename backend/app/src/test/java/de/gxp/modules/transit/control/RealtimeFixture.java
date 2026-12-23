package de.gxp.modules.transit.control;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.time.Instant;
import java.util.zip.GZIPOutputStream;

import com.google.transit.realtime.GtfsRealtime.FeedEntity;
import com.google.transit.realtime.GtfsRealtime.FeedHeader;
import com.google.transit.realtime.GtfsRealtime.FeedMessage;
import com.google.transit.realtime.GtfsRealtime.TripDescriptor;
import com.google.transit.realtime.GtfsRealtime.TripUpdate;
import com.google.transit.realtime.GtfsRealtime.TripUpdate.StopTimeEvent;
import com.google.transit.realtime.GtfsRealtime.TripUpdate.StopTimeUpdate;

/** Synthetic GTFS-realtime messages. */
final class RealtimeFixture {

    private RealtimeFixture() {
    }

    static TripUpdate.Builder trip(String tripId, String startDate, StopTimeUpdate.Builder... stops) {
        TripUpdate.Builder update = TripUpdate.newBuilder()
                .setTrip(TripDescriptor.newBuilder().setTripId(tripId).setStartDate(startDate));
        for (StopTimeUpdate.Builder stop : stops) {
            update.addStopTimeUpdate(stop);
        }
        return update;
    }

    static StopTimeUpdate.Builder stop(int sequence, String stopId) {
        return StopTimeUpdate.newBuilder().setStopSequence(sequence).setStopId(stopId);
    }

    static StopTimeUpdate.Builder late(int sequence, String stopId, int seconds) {
        StopTimeEvent.Builder delay = StopTimeEvent.newBuilder().setDelay(seconds);
        return stop(sequence, stopId).setArrival(delay).setDeparture(delay);
    }

    static StopTimeUpdate.Builder skipped(int sequence, String stopId) {
        return stop(sequence, stopId).setScheduleRelationship(StopTimeUpdate.ScheduleRelationship.SKIPPED);
    }

    static byte[] feed(Instant builtAt, TripUpdate.Builder... updates) {
        FeedMessage.Builder message = FeedMessage.newBuilder()
                .setHeader(FeedHeader.newBuilder()
                        .setGtfsRealtimeVersion("2.0")
                        .setTimestamp(builtAt.getEpochSecond()));
        int id = 0;
        for (TripUpdate.Builder update : updates) {
            message.addEntity(FeedEntity.newBuilder().setId("e" + id++).setTripUpdate(update));
        }
        return message.build().toByteArray();
    }

    static byte[] gzipped(byte[] plain) {
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        try (GZIPOutputStream out = new GZIPOutputStream(bytes)) {
            out.write(plain);
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
        return bytes.toByteArray();
    }
}
