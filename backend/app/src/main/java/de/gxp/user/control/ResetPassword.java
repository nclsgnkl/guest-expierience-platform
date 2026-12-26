package de.gxp.user.control;

import java.io.Console;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

import de.gxp.audit.control.AuditControl;

/**
 * The command for a forgotten password, run on the box itself inside the app's container
 * ({@code backend/README.md}). It is a program of its own beside the running app and has no
 * endpoint: whoever can start it could read the database anyway.
 *
 * <p>The password is only ever typed into the terminal, unseen. The account's sessions in
 * the running app end because it compares each with the stored password
 * ({@link UserControl#isCurrent}).
 */
class ResetPassword {

    /** Stands in the audit log where a request would have its address. */
    static final String ADDRESS = "console";

    private ResetPassword() {
    }

    public static void main(String[] args) {
        System.exit(run(args, System.console()));
    }

    static int run(String[] args, Console console) {
        if (args.length > 0) {
            // not repeated: it may be a password
            return refuse("This command takes no arguments; it asks for everything.");
        }
        if (console == null) {
            return refuse("This command needs a terminal to ask for the password.");
        }
        try (Connection database = DriverManager.getConnection(System.getenv("GXP_DB_JDBC_URL"),
                System.getenv("GXP_DB_USERNAME"), System.getenv("GXP_DB_PASSWORD"))) {
            List<String> accounts = activeAccounts(database);
            if (accounts.isEmpty()) {
                return refuse("There is no active account.");
            }
            console.printf("Accounts: %s%n", String.join(", ", accounts));
            String username = accounts.getFirst();
            if (accounts.size() > 1) {
                username = console.readLine("Account: ");
                if (username == null || !accounts.contains(username.strip())) {
                    return refuse("There is no such account.");
                }
                username = username.strip();
            }
            char[] password = console.readPassword("New password for %s: ", username);
            char[] repeated = console.readPassword("Repeat it: ");
            if (password == null || !Arrays.equals(password, repeated)) {
                return refuse("The two entries differ.");
            }
            String problem = problemOf(password);
            if (problem != null) {
                return refuse(problem);
            }
            if (!reset(database, username, new String(password))) {
                return refuse("There is no such account.");
            }
            console.printf("Done. %s logs in with the new password; every open session has ended.%n", username);
            return 0;
        } catch (SQLException e) {
            // the state only: a driver's message can quote the address or a row
            return refuse("The database cannot be used (" + e.getSQLState() + "). Is it running?");
        }
    }

    private static int refuse(String reason) {
        System.err.println(reason + " Nothing was changed.");
        return 1;
    }

    /** What speaks against the password, or null. */
    static String problemOf(char[] password) {
        if (password.length < UserControl.MINIMUM_PASSWORD_LENGTH) {
            return "The password must have at least " + UserControl.MINIMUM_PASSWORD_LENGTH + " characters.";
        }
        for (char character : password) {
            if (character == '\uFFFD') {
                return "The terminal did not pass on a character. Use letters without accents, digits and signs.";
            }
        }
        return null;
    }

    private static List<String> activeAccounts(Connection database) throws SQLException {
        try (PreparedStatement query = database.prepareStatement(
                "select username from manager_user where active order by id"); ResultSet rows = query.executeQuery()) {
            List<String> accounts = new ArrayList<>();
            while (rows.next()) {
                accounts.add(rows.getString(1));
            }
            return accounts;
        }
    }

    /** @return false when no active account has that name */
    static boolean reset(Connection database, String username, String password) throws SQLException {
        String hash = new Pbkdf2PasswordHasher(Pbkdf2PasswordHasher.DEFAULT_ITERATIONS).hash(password);
        database.setAutoCommit(false);
        try (PreparedStatement update = database.prepareStatement(
                "update manager_user set password_hash = ?, updated_at = now() where username = ? and active");
                PreparedStatement audit = database.prepareStatement(
                        "insert into audit_entry (occurred_at, address, via_proxy, action, entity, entity_id)"
                                + " values (now(), ?, false, ?, ?, ?)")) {
            update.setString(1, hash);
            update.setString(2, username);
            if (update.executeUpdate() != 1) {
                database.rollback();
                return false;
            }
            audit.setString(1, ADDRESS);
            audit.setString(2, AuditControl.ACTION_PASSWORD_RESET);
            audit.setString(3, AuditControl.ENTITY_USER);
            audit.setString(4, username);
            audit.executeUpdate();
            database.commit();
            return true;
        }
    }
}
