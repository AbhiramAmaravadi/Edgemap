package dev.netsim.api.mail;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;

import dev.netsim.api.config.NetsimProperties;

/**
 * Chooses how email is sent:
 * <ul>
 *   <li>{@code api}: a provider's HTTPS API (Brevo or Resend). Production default, because many
 *       hosts block outbound SMTP.</li>
 *   <li>{@code smtp}: any SMTP server ({@code spring.mail.*}).</li>
 *   <li>{@code log}: prints emails to the console, for local development. It puts working links in
 *       the log, so production refuses it ({@code netsim.mail.log-allowed=false}).</li>
 * </ul>
 */
@Configuration(proxyBeanMethods = false)
class MailConfig {

    private static final Logger log = LoggerFactory.getLogger(MailConfig.class);

    @Bean
    Mailer mailer(NetsimProperties props, ObjectProvider<JavaMailSender> smtp,
            @Value("${spring.mail.host:}") String smtpHost,
            @Value("${netsim.mail.log-allowed:true}") boolean logAllowed) {
        String mode = props.mail().mode();
        if ("api".equals(mode)) {
            return new HttpApiMailer(props.mail().provider(), props.mail().apiKey(), props.mail().from());
        }
        if ("log".equals(mode)) {
            if (!logAllowed) throw new IllegalStateException("netsim.mail.mode=log is not allowed here (it would put sign-in links in the logs)");
            log.warn("netsim.mail.mode=log: emails are printed to the console. Development only!");
            return (to, subject, body) -> log.info("""

                    ======== EMAIL (dev mode, not sent) ========
                    To: {}
                    Subject: {}

                    {}
                    ============================================""", to, subject, body);
        }
        if (!"smtp".equals(mode)) throw new IllegalStateException("netsim.mail.mode must be 'api', 'smtp' or 'log'");
        JavaMailSender sender = smtp.getIfAvailable();
        if (sender == null || smtpHost.isBlank()) throw new IllegalStateException("netsim.mail.mode=smtp needs SMTP_HOST (spring.mail.host)");
        String from = props.mail().from();
        return (to, subject, body) -> {
            SimpleMailMessage message = new SimpleMailMessage();
            message.setFrom(from);
            message.setTo(to);
            message.setSubject(subject);
            message.setText(body);
            sender.send(message);
        };
    }
}
