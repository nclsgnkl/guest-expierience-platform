package de.gxp.modules.surroundings.control;

import java.net.URI;
import java.net.URISyntaxException;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.regex.Pattern;

import de.gxp.api.model.SurroundingsAdoptedPlaceDto;
import de.gxp.api.model.SurroundingsBenefitDto;
import de.gxp.api.model.SurroundingsExtrasDto;
import de.gxp.api.model.SurroundingsModuleContentDto;
import de.gxp.api.model.SurroundingsOwnPlaceDto;
import de.gxp.infrastructure.http.ApiErrors;
import de.gxp.modulespi.ModuleTexts;

/**
 * What the contract cannot express about the content: it bounds lengths, ranges
 * and patterns. Messages name fields, never what they hold.
 */
final class ContentRules {

    private static final int MAX_PLACES = 100;
    private static final int MAX_SIGNATURE = 60;
    private static final int MAX_NOTE = 500;
    private static final int MAX_OFFER = 60;
    private static final int MAX_REDEMPTION = 120;
    private static final Pattern LINE_BREAK = Pattern.compile("\\R");

    /** Collected by their length, because each check asks the property for its main language. */
    private final Map<Integer, Map<String, Map<String, String>>> texts = new HashMap<>();

    private ContentRules() {
    }

    /** Fills in what was left out. */
    static SurroundingsModuleContentDto complete(SurroundingsModuleContentDto content) {
        content.setSignature(orEmpty(content.getSignature()));
        content.setAdoptedPlaces(orEmpty(content.getAdoptedPlaces()));
        content.setOwnPlaces(orEmpty(content.getOwnPlaces()));
        content.setAutomaticUpdates(!Boolean.FALSE.equals(content.getAutomaticUpdates()));
        for (SurroundingsAdoptedPlaceDto adopted : content.getAdoptedPlaces()) {
            if (adopted != null) {
                adopted.setExtras(complete(adopted.getExtras()));
            }
        }
        for (SurroundingsOwnPlaceDto own : content.getOwnPlaces()) {
            if (own != null) {
                own.setExtras(complete(own.getExtras()));
                own.setName(own.getName().strip());
                if (own.getId() == null) {
                    own.setId("own/" + UUID.randomUUID());
                }
            }
        }
        return content;
    }

    private static SurroundingsExtrasDto complete(SurroundingsExtrasDto given) {
        SurroundingsExtrasDto extras = given == null ? new SurroundingsExtrasDto() : given;
        extras.setNote(orEmpty(extras.getNote()));
        extras.setImages(orEmpty(extras.getImages()));
        extras.setRecommended(Boolean.TRUE.equals(extras.getRecommended()));
        extras.setPartner(Boolean.TRUE.equals(extras.getPartner()));
        return extras;
    }

    private static <T> List<T> orEmpty(List<T> list) {
        return list == null ? new ArrayList<>() : list;
    }

    private static Map<String, String> orEmpty(Map<String, String> texts) {
        return texts == null ? new HashMap<>() : texts;
    }

    /** Answers {@code 400} unless the {@link #complete completed} content can be stored. */
    static void validate(SurroundingsModuleContentDto content, ModuleTexts moduleTexts) {
        new ContentRules().check(content, moduleTexts);
    }

    private void check(SurroundingsModuleContentDto content, ModuleTexts moduleTexts) {
        requireEach("adoptedPlaces.place", content.getAdoptedPlaces().stream()
                .map(adopted -> adopted == null ? null : adopted.getPlace()).toList());
        requireEach("ownPlaces.id", content.getOwnPlaces().stream().map(own -> own == null ? null : own.getId())
                .toList());
        if (content.getAdoptedPlaces().size() + content.getOwnPlaces().size() > MAX_PLACES) {
            throw invalid("adoptedPlaces and ownPlaces hold at most " + MAX_PLACES + " places together");
        }
        line("signature", content.getSignature(), MAX_SIGNATURE);
        for (int i = 0; i < content.getAdoptedPlaces().size(); i++) {
            check("adoptedPlaces[" + i + "].extras", content.getAdoptedPlaces().get(i).getExtras());
        }
        for (int i = 0; i < content.getOwnPlaces().size(); i++) {
            SurroundingsOwnPlaceDto own = content.getOwnPlaces().get(i);
            String field = "ownPlaces[" + i + "]";
            requireLine(field + ".name", own.getName());
            if (own.getAddress() != null) {
                requireLine(field + ".address", own.getAddress());
            }
            check(field + ".extras", own.getExtras());
        }
        texts.forEach((maxLength, fields) -> moduleTexts.requireValid(fields, maxLength));
    }

    private void check(String field, SurroundingsExtrasDto extras) {
        requireEach(field + ".images", extras.getImages());
        text(field + ".note", extras.getNote(), MAX_NOTE);
        if (extras.getLink() != null) {
            requireLink(field + ".link", extras.getLink());
        }
        SurroundingsBenefitDto benefit = extras.getBenefit();
        if (benefit != null) {
            if (orEmpty(benefit.getOffer()).isEmpty() || orEmpty(benefit.getRedemption()).isEmpty()) {
                throw invalid(field + ".benefit needs both offer and redemption");
            }
            line(field + ".benefit.offer", benefit.getOffer(), MAX_OFFER);
            line(field + ".benefit.redemption", benefit.getRedemption(), MAX_REDEMPTION);
        }
    }

    /** An empty one is none. */
    private void text(String field, Map<String, String> languages, int maxLength) {
        if (!languages.isEmpty()) {
            texts.computeIfAbsent(maxLength, length -> new LinkedHashMap<>()).put(field, languages);
        }
    }

    private void line(String field, Map<String, String> languages, int maxLength) {
        text(field, languages, maxLength);
        languages.forEach((language, text) -> {
            if (text != null && LINE_BREAK.matcher(text).find()) {
                throw ApiErrors.badRequest("invalid-text", field + " must be a single line without line breaks");
            }
        });
    }

    private static void requireEach(String field, List<?> values) {
        if (values.contains(null)) {
            throw invalid(field + " must not be null");
        }
        if (new HashSet<>(values).size() < values.size()) {
            throw invalid(field + " must not hold the same twice");
        }
    }

    private static void requireLine(String field, String value) {
        if (value.isBlank() || !Place.printable(value)) {
            throw ApiErrors.badRequest("invalid-text",
                    field + " must be a single line, not blank and without control characters");
        }
    }

    private static void requireLink(String field, String link) {
        requireLine(field, link);
        try {
            URI uri = new URI(link);
            // no host but an authority: one with an umlaut
            if ("https".equalsIgnoreCase(uri.getScheme()) && uri.getRawAuthority() != null
                    && uri.getRawAuthority().indexOf('@') < 0) {
                return;
            }
        } catch (URISyntaxException e) {
            // the message would quote the link
        }
        throw invalid(field + " must be an https address");
    }

    private static RuntimeException invalid(String message) {
        return ApiErrors.badRequest("validation-failed", message);
    }
}
