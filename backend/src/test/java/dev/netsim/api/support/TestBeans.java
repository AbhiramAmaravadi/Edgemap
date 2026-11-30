package dev.netsim.api.support;

import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;

import dev.netsim.api.auth.BreachedPasswordChecker;
import dev.netsim.api.mail.Mailer;

@TestConfiguration(proxyBeanMethods = false)
class TestBeans {

    @Bean
    Mailbox mailbox() {
        return new Mailbox();
    }

    /** Captures emails instead of sending them, so tests can read the links. */
    @Bean
    @Primary
    Mailer capturingMailer(Mailbox mailbox) {
        return mailbox::deliver;
    }

    /** Stand-in for Have I Been Pwned: any password containing "pwned" counts as breached. */
    @Bean
    @Primary
    BreachedPasswordChecker fakeBreachedPasswords() {
        return password -> password.toLowerCase().contains("pwned");
    }
}
