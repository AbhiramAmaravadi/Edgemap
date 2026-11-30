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
 * Chooses how email is sent: {@code netsim.mail.mode=smtp} (production) or {@code log}, which
 * prints emails to the console for local development. Log mode puts working links in the log, so
 * it must never be used in production; the default is smtp.
 */
@Configuration(proxyBeanMethods = false)
class MailConfig {

    private static final Logger log = LoggerFactory.getLogger(MailConfig.class);

    @Bean
    Mailer mailer(NetsimProperties props, ObjectProvider<JavaMailSender> smtp,
            @Value("${spring.mail.host:}") String smtpHost) {
        String mode = props.mail().mode();
        if ("log".equals(mode)) {
            log.warn("netsim.mail.mode=log: emails are printed to the console. Development only!");
            return (to, subject, body) -> log.info("""

                    ======== EMAIL (dev mode, not sent) ========
                    To: {}
                    Subject: {}

                    {}
                    ============================================""", to, subject, body);
        }
        if (!"smtp".equals(mode)) throw new IllegalStateException("netsim.mail.mode must be 'smtp' or 'log'");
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
