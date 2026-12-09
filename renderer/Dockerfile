# PosterForge renderer (Java) - multi-stage build:
# stage 1 compiles + tests with Maven, stage 2 only contains the JRE and the jar.
FROM maven:3.9-eclipse-temurin-21 AS build
WORKDIR /src
COPY pom.xml .
RUN mvn -q -B dependency:go-offline
COPY src ./src
RUN mvn -q -B package

FROM eclipse-temurin:21-jre
# Java2D needs fontconfig to draw text in a headless container.
RUN apt-get update && apt-get install -y --no-install-recommends fontconfig && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=build /src/target/posterforge-renderer.jar .
EXPOSE 8080
CMD ["java", "-Djava.awt.headless=true", "-jar", "posterforge-renderer.jar"]
