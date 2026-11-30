package dev.netsim.api.support;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.fail;

import java.time.Duration;
import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Collects emails "sent" during tests. Emails are sent asynchronously, so reads wait a little. */
public class Mailbox {

    public record Mail(String to, String subject, String body) {

        /** The token from a link like {@code https://.../#signup=TOKEN}. */
        public String token(String kind) {
            Matcher m = Pattern.compile("#" + kind + "=([A-Za-z0-9_-]+)").matcher(body);
            if (!m.find()) fail("No #" + kind + "= link in email: " + body);
            return m.group(1);
        }
    }

    private final List<Mail> mails = new CopyOnWriteArrayList<>();

    void deliver(String to, String subject, String body) {
        mails.add(new Mail(to, subject, body));
    }

    public void clear() {
        mails.clear();
    }

    public Mail await(String to) throws InterruptedException {
        long deadline = System.nanoTime() + Duration.ofSeconds(5).toNanos();
        while (System.nanoTime() < deadline) {
            for (Mail m : mails) {
                if (m.to().equals(to)) {
                    mails.remove(m);
                    return m;
                }
            }
            Thread.sleep(20);
        }
        return fail("No email arrived for " + to);
    }

    public void assertNothingFor(String to) throws InterruptedException {
        Thread.sleep(500); // give the async sender a chance to (wrongly) deliver something
        assertThat(mails).noneMatch(m -> m.to().equals(to));
    }
}
