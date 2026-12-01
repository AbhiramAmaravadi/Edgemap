package dev.netsim.api.mail;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Async;
import org.springframework.stereotype.Service;

import dev.netsim.api.config.NetsimProperties;

/**
 * The account emails. Sending is asynchronous: the API answers right away whether or not an email
 * goes out, so response times don't reveal whether an address has an account.
 *
 * <p>Links put the token in the URL fragment ({@code #reset=...}). Browsers never send the fragment
 * to a server, so the token stays out of server and proxy logs and out of Referer headers.
 */
@Service
public class AccountEmails {

    private static final Logger log = LoggerFactory.getLogger(AccountEmails.class);

    private final Mailer mailer;
    private final String baseUrl;

    public AccountEmails(Mailer mailer, NetsimProperties props) {
        this.mailer = mailer;
        this.baseUrl = props.baseUrl().replaceAll("/+$", "");
    }

    @Async
    public void sendSignupLink(String to, String token) {
        send(to, "Finish creating your Edgemap account", """
                Hi,

                Someone (hopefully you) asked to create an Edgemap account with this email address.
                Open this link to choose your password. It works once and expires in 1 hour:

                %s/#signup=%s

                If this wasn't you, ignore this email and no account will be created.
                """.formatted(baseUrl, token));
    }

    @Async
    public void sendAlreadyRegistered(String to, String resetToken) {
        send(to, "You already have an Edgemap account", """
                Hi,

                Someone tried to create an Edgemap account with this email address, but you already have one.
                Just log in. If you've forgotten your password, this link lets you set a new one.
                It works once and expires in 30 minutes:

                %s/#reset=%s

                If this wasn't you, you can ignore this email. Your account has not been changed.
                """.formatted(baseUrl, resetToken));
    }

    @Async
    public void sendResetLink(String to, String token) {
        send(to, "Reset your Edgemap password", """
                Hi,

                Open this link to choose a new password. It works once and expires in 30 minutes:

                %s/#reset=%s

                After the reset, you'll be logged out on every device.
                If you didn't ask for this, ignore this email. Your password has not been changed.
                """.formatted(baseUrl, token));
    }

    @Async
    public void sendPasswordChanged(String to) {
        send(to, "Your Edgemap password was changed", """
                Hi,

                The password for your Edgemap account was just changed, and other devices were logged out.
                If this wasn't you, reset your password straight away at %s
                """.formatted(baseUrl));
    }

    private void send(String to, String subject, String body) {
        try {
            mailer.send(to, subject, body);
        }
        catch (RuntimeException ex) {
            log.error("Could not send '{}' email: {}", subject, ex.getClass().getSimpleName());
        }
    }
}
