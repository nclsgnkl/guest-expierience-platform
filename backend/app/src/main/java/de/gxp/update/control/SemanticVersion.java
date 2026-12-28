package de.gxp.update.control;

import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * {@code MAJOR.MINOR.PATCH[-QUALIFIER]}. The qualifier is the number of the build
 * ({@code 1.0.0-23}: at most nine digits, no leading zero) or a text ({@code 1.0.0-SNAPSHOT}).
 * The three numbers decide first. On a tie a qualifier sorts BELOW none
 * ({@code 1.0.0-23 < 1.0.0}), two numbers compare numerically, two texts byte-wise,
 * and a number sorts ABOVE a text: unlike in SemVer, because a build of the CI is to
 * replace a local one. With nine digits a number fits into an int here and into bash's
 * arithmetic there.
 *
 * <p><b>The updater must apply the same rule</b> ({@code version_le}, never {@code sort -V}):
 * a version that is higher here and refused as a downgrade there would leave the box stuck
 * on a request for good. {@code backend/updater/test/fixtures/versions.txt} holds both, and
 * {@code sign-manifest.sh} with the same regex, to it.
 */
record SemanticVersion(int major, int minor, int patch, String qualifier) implements Comparable<SemanticVersion> {

    static final Pattern PATTERN = Pattern.compile(
            "^([0-9]{1,9})\\.([0-9]{1,9})\\.([0-9]{1,9})(?:-(0|[1-9][0-9]{0,8}|[0-9]{0,31}[A-Za-z.][A-Za-z0-9.]{0,31}))?$");

    /** @throws IllegalArgumentException for anything the pattern does not admit (never echoes the input) */
    static SemanticVersion parse(String text) {
        Matcher matcher = text == null ? null : PATTERN.matcher(text);
        if (matcher == null || !matcher.matches()) {
            throw new IllegalArgumentException("not a semantic version");
        }
        return new SemanticVersion(Integer.parseInt(matcher.group(1)), Integer.parseInt(matcher.group(2)),
                Integer.parseInt(matcher.group(3)), matcher.group(4));
    }

    @Override
    public int compareTo(SemanticVersion other) {
        int byNumber = major != other.major ? Integer.compare(major, other.major)
                : minor != other.minor ? Integer.compare(minor, other.minor)
                : Integer.compare(patch, other.patch);
        if (byNumber != 0) {
            return byNumber;
        }
        if (qualifier == null) {
            return other.qualifier == null ? 0 : 1;
        }
        if (other.qualifier == null) {
            return -1;
        }
        boolean isBuild = isNumber(qualifier);
        if (isBuild != isNumber(other.qualifier)) {
            return isBuild ? 1 : -1;
        }
        return isBuild ? Integer.compare(Integer.parseInt(qualifier), Integer.parseInt(other.qualifier))
                : qualifier.compareTo(other.qualifier);
    }

    SemanticVersion withoutQualifier() {
        return new SemanticVersion(major, minor, patch, null);
    }

    private static boolean isNumber(String qualifier) {
        return qualifier.chars().allMatch(c -> c >= '0' && c <= '9');
    }

    @Override
    public String toString() {
        return major + "." + minor + "." + patch + (qualifier == null ? "" : "-" + qualifier);
    }
}
