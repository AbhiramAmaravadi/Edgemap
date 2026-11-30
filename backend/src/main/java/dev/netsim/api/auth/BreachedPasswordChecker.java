package dev.netsim.api.auth;

/** Answers "has this password appeared in a known data breach?". */
@FunctionalInterface
public interface BreachedPasswordChecker {

    boolean isBreached(String password);
}
