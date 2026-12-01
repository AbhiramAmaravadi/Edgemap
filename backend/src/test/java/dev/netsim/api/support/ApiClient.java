package dev.netsim.api.support;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import jakarta.servlet.http.Cookie;

import org.springframework.http.MediaType;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * A tiny browser stand-in on top of MockMvc: it keeps cookies between requests and, like our
 * frontend, copies the XSRF-TOKEN cookie into the X-XSRF-TOKEN header on state-changing requests.
 */
public class ApiClient {

    public static final String CSRF_COOKIE = "__Host-XSRF-TOKEN";

    private static final JsonMapper JSON = JsonMapper.builder().build();

    private final MockMvc mvc;
    private final Map<String, String> cookies = new LinkedHashMap<>();
    private String ip = "203.0.113.10";
    private boolean sendCsrf = true;
    private String csrfHeaderOverride;
    private final Map<String, String> extraHeaders = new LinkedHashMap<>();

    ApiClient(MockMvc mvc) {
        this.mvc = mvc;
    }

    public static String json(String... keyValues) {
        Map<String, String> map = new LinkedHashMap<>();
        for (int i = 0; i < keyValues.length; i += 2) map.put(keyValues[i], keyValues[i + 1]);
        return JSON.writeValueAsString(map);
    }

    public ApiClient fromIp(String ip) {
        this.ip = ip;
        return this;
    }

    public ApiClient withoutCsrfHeader() {
        this.sendCsrf = false;
        return this;
    }

    /** Sends this value as X-XSRF-TOKEN instead of the cookie's value. */
    public ApiClient withCsrfHeader(String value) {
        this.csrfHeaderOverride = value;
        return this;
    }

    /** Sends this header on every request, like a proxy in front of the API would. */
    public ApiClient withHeader(String name, String value) {
        extraHeaders.put(name, value);
        return this;
    }

    public String cookie(String name) {
        return cookies.get(name);
    }

    public void setCookie(String name, String value) {
        cookies.put(name, value);
    }

    public Response get(String path) throws Exception {
        return send(MockMvcRequestBuilders.get(path), null, false);
    }

    public Response post(String path, String body) throws Exception {
        return send(MockMvcRequestBuilders.post(path), body, true);
    }

    public Response put(String path, String body) throws Exception {
        return send(MockMvcRequestBuilders.put(path), body, true);
    }

    public Response delete(String path, String body) throws Exception {
        return send(MockMvcRequestBuilders.delete(path), body, true);
    }

    private Response send(MockHttpServletRequestBuilder req, String body, boolean mutating) throws Exception {
        if (mutating && sendCsrf) {
            if (!cookies.containsKey(CSRF_COOKIE)) get("/api/auth/csrf");
            req.header("X-XSRF-TOKEN", csrfHeaderOverride != null ? csrfHeaderOverride : cookies.get(CSRF_COOKIE));
        }
        if (body != null) req.contentType(MediaType.APPLICATION_JSON).content(body);
        cookies.forEach((k, v) -> req.cookie(new Cookie(k, v)));
        extraHeaders.forEach(req::header);
        String from = ip;
        req.with(r -> {
            r.setRemoteAddr(from);
            return r;
        });
        MockHttpServletResponse res = mvc.perform(req).andReturn().getResponse();
        for (String header : res.getHeaders("Set-Cookie")) {
            String[] parts = header.split(";")[0].split("=", 2);
            String name = parts[0].trim();
            String value = parts.length > 1 ? parts[1].trim() : "";
            if (value.isEmpty() || header.toLowerCase().contains("max-age=0")) cookies.remove(name);
            else cookies.put(name, value);
        }
        return new Response(res);
    }

    public record Response(MockHttpServletResponse raw) {

        public int status() {
            return raw.getStatus();
        }

        public String body() throws Exception {
            return raw.getContentAsString();
        }

        public JsonNode json() throws Exception {
            return JSON.readTree(body());
        }

        public String code() throws Exception {
            return json().path("code").asString();
        }

        public List<String> setCookies() {
            return raw.getHeaders("Set-Cookie");
        }

        public String setCookie(String name) {
            return setCookies().stream().filter(c -> c.startsWith(name + "=")).findFirst().orElse(null);
        }

        public Response expectStatus(int expected) throws Exception {
            assertThat(status()).as("HTTP status, body: %s", body()).isEqualTo(expected);
            return this;
        }
    }
}
