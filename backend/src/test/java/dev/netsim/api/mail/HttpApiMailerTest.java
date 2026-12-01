package dev.netsim.api.mail;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.io.IOException;
import java.net.InetSocketAddress;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.support.StaticListableBeanFactory;
import org.springframework.mail.javamail.JavaMailSender;

import com.sun.net.httpserver.Headers;
import com.sun.net.httpserver.HttpServer;

import dev.netsim.api.config.NetsimProperties;
import dev.netsim.api.mail.HttpApiMailer.Provider;
import dev.netsim.api.mail.HttpApiMailer.Sender;

/** Sends real HTTP requests to a fake provider on localhost and checks exactly what arrives. */
class HttpApiMailerTest {

    private static final String KEY = "xkeysib-test-0123456789abcdef";
    private static final String FROM = "Edgemap <edgemap.app@gmail.com>";

    record Received(String method, String path, Headers headers, String body) {}

    private HttpServer server;
    private final List<Received> received = new ArrayList<>();
    private volatile int replyStatus = 201;
    private volatile String replyBody = "{\"messageId\":\"<1@smtp-relay.mailin.fr>\"}";

    @BeforeEach
    void startFakeProvider() throws IOException {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/", exchange -> {
            String body = new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
            received.add(new Received(exchange.getRequestMethod(), exchange.getRequestURI().getPath(), exchange.getRequestHeaders(), body));
            byte[] out = replyBody.getBytes(StandardCharsets.UTF_8);
            exchange.sendResponseHeaders(replyStatus, out.length);
            exchange.getResponseBody().write(out);
            exchange.close();
        });
        server.start();
    }

    @AfterEach
    void stop() {
        server.stop(0);
    }

    private URI fake(String path) {
        return URI.create("http://127.0.0.1:" + server.getAddress().getPort() + path);
    }

    @Test
    void brevoGetsItsFormatAndTheKeyInTheApiKeyHeader() {
        new HttpApiMailer(Provider.BREVO, fake("/v3/smtp/email"), KEY, FROM)
                .send("ada@example.com", "Reset your Edgemap password", "Hi,\nOpen this link: https://x/#reset=abc");

        assertThat(received).hasSize(1);
        Received r = received.get(0);
        assertThat(r.method()).isEqualTo("POST");
        assertThat(r.path()).isEqualTo("/v3/smtp/email");
        assertThat(r.headers().getFirst("api-key")).isEqualTo(KEY);
        assertThat(r.headers().getFirst("Authorization")).isNull();
        assertThat(r.headers().getFirst("Content-Type")).isEqualTo("application/json");
        assertThat(r.body()).isEqualTo("""
                {"sender":{"name":"Edgemap","email":"edgemap.app@gmail.com"},\
                "to":[{"email":"ada@example.com"}],\
                "subject":"Reset your Edgemap password",\
                "textContent":"Hi,\\nOpen this link: https://x/#reset=abc"}""");
    }

    @Test
    void resendGetsItsFormatAndABearerToken() {
        replyStatus = 200;
        new HttpApiMailer(Provider.RESEND, fake("/emails"), "re_test_key", "Edgemap <no-reply@mail.example.dev>")
                .send("ada@example.com", "Subject", "Body");

        Received r = received.get(0);
        assertThat(r.path()).isEqualTo("/emails");
        assertThat(r.headers().getFirst("Authorization")).isEqualTo("Bearer re_test_key");
        assertThat(r.headers().getFirst("api-key")).isNull();
        assertThat(r.body()).isEqualTo("""
                {"from":"Edgemap <no-reply@mail.example.dev>","to":["ada@example.com"],"subject":"Subject","text":"Body"}""");
    }

    @Test
    void anErrorFromTheProviderIsAnExceptionSoItGetsLogged() {
        replyStatus = 401;
        replyBody = "{\"code\":\"unauthorized\",\"message\":\"Key not found\"}";
        HttpApiMailer mailer = new HttpApiMailer(Provider.BREVO, fake("/"), KEY, FROM);

        assertThatThrownBy(() -> mailer.send("ada@example.com", "s", "b"))
                .isInstanceOf(IllegalStateException.class)
                .hasMessage("Brevo API returned HTTP 401")
                .hasMessageNotContaining(KEY);
    }

    @Test
    void anUnreachableProviderIsAnExceptionNotAHang() {
        URI nobodyListening = fake("/");
        server.stop(0);
        HttpApiMailer mailer = new HttpApiMailer(Provider.BREVO, nobodyListening, KEY, FROM);

        assertThatThrownBy(() -> mailer.send("ada@example.com", "s", "b"))
                .isInstanceOf(IllegalStateException.class)
                .hasMessage("Brevo API unreachable");
    }

    @Test
    void userTextCannotBreakOutOfTheJson() {
        new HttpApiMailer(Provider.RESEND, fake("/"), "k", FROM)
                .send("ada@example.com", "a \"quoted\" \\ subject", "tab\there\r\nbell\u0007");

        assertThat(received.get(0).body()).contains(
                "\"subject\":\"a \\\"quoted\\\" \\\\ subject\"",
                "\"text\":\"tab\\there\\r\\nbell\\u0007\"");
    }

    @Test
    void theSenderSettingIsParsed() {
        assertThat(Sender.parse("Edgemap <a@b.dev>")).isEqualTo(new Sender("Edgemap", "a@b.dev"));
        assertThat(Sender.parse("\"Edgemap Team\" <a@b.dev>")).isEqualTo(new Sender("Edgemap Team", "a@b.dev"));
        assertThat(Sender.parse("  a@b.dev ")).isEqualTo(new Sender("", "a@b.dev"));
        assertThat(Sender.parse("a@b.dev").header()).isEqualTo("a@b.dev");
        assertThatThrownBy(() -> Sender.parse("Edgemap")).isInstanceOf(IllegalStateException.class);
        assertThatThrownBy(() -> Sender.parse("Edgemap <not-an-email>")).isInstanceOf(IllegalStateException.class);
    }

    @Test
    void misconfigurationStopsTheAppAtStartup() {
        assertThatThrownBy(() -> new HttpApiMailer("brevo", "", FROM))
                .hasMessageContaining("MAIL_API_KEY");
        assertThatThrownBy(() -> new HttpApiMailer("mailchimp", KEY, FROM))
                .hasMessageContaining("'brevo' or 'resend'");
        assertThat(new HttpApiMailer("Resend", KEY, FROM)).isNotNull();
    }

    @Test
    void productionRefusesLogModeAndApiModeNeedsAKey() {
        MailConfig config = new MailConfig();
        var noSmtp = new StaticListableBeanFactory().getBeanProvider(JavaMailSender.class);

        assertThatThrownBy(() -> config.mailer(props("log", ""), noSmtp, "", false))
                .hasMessageContaining("not allowed");
        assertThat(config.mailer(props("log", ""), noSmtp, "", true)).isNotNull();
        assertThatThrownBy(() -> config.mailer(props("api", ""), noSmtp, "", false))
                .hasMessageContaining("MAIL_API_KEY");
        assertThat(config.mailer(props("api", KEY), noSmtp, "", false)).isInstanceOf(HttpApiMailer.class);
    }

    @Test
    void theApiKeyNeverShowsUpInToString() {
        assertThat(props("api", KEY).mail().toString()).doesNotContain(KEY).contains("apiKey=***");
    }

    private static NetsimProperties props(String mode, String key) {
        return new NetsimProperties("http://localhost:5173",
                new NetsimProperties.Mail(mode, FROM, "brevo", key),
                null, null, null, null, null, null);
    }
}
