# Production image for the Edgemap API (Render builds this from the backend/ folder).
#
# Two stages: a full JDK with Maven builds the jar, and only a small JRE plus that jar ship.
# Tests are not run here: CI runs them (with Docker for a real PostgreSQL) before anything merges.

# ---------- build ----------
FROM eclipse-temurin:21-jdk-alpine AS build
WORKDIR /src
# Dependencies first, so Docker can reuse this layer when only the source code changes.
COPY .mvn/ .mvn/
COPY mvnw pom.xml ./
RUN chmod +x mvnw && ./mvnw -B -q dependency:go-offline
COPY src/ src/
RUN ./mvnw -B -q -DskipTests package && cp target/netsim-api-*.jar /src/app.jar

# ---------- run ----------
FROM eclipse-temurin:21-jre-alpine
# An unprivileged user with no shell and no home directory: if the app were ever compromised, the
# attacker wouldn't be root inside the container.
RUN addgroup -S app && adduser -S -G app -H -s /sbin/nologin app
WORKDIR /app
# Owned by root: the app user can read the jar but not change it.
COPY --from=build --chown=root:root /src/app.jar /app/app.jar
USER app

# prod profile: origin guard required, real email only, settings in application-prod.properties.
# JVM: fit in Render's 512 MB, use the simple GC that suits a fraction of a CPU, and exit (so
# Render restarts the service) instead of limping on after running out of memory.
ENV SPRING_PROFILES_ACTIVE=prod \
    JAVA_TOOL_OPTIONS="-XX:MaxRAMPercentage=70 -XX:+UseSerialGC -Xss512k -XX:+ExitOnOutOfMemoryError"

EXPOSE 8080
ENTRYPOINT ["java", "-jar", "/app/app.jar"]
