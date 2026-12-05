package com.safehood.securityapp;

import java.io.IOException;
import java.io.StringReader;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.regex.Pattern;
import javax.xml.parsers.DocumentBuilderFactory;
import org.w3c.dom.Element;
import org.w3c.dom.Node;
import org.xml.sax.InputSource;
import org.xml.sax.SAXException;
import org.xml.sax.helpers.DefaultHandler;

/** Local Wi-Fi setup for the tested FOCUS72-W hotspot profile. */
final class CameraPairingMotorola {
    static final String HOTSPOT_ADDRESS = "192.168.193.1";
    private static final String VERSION = "03.10.34";
    private static final String COMMAND = "/?action=command&command=";
    private static final Pattern HOTSPOT = Pattern.compile("(?i)CameraHD-0172([0-9a-f]{6})");
    private static final Pattern ACK = Pattern.compile("setup_wireless_save: *(-?[0-9]{1,5})");

    interface LocalRequests {
        CameraPairingOnvif.Reply get(String endpoint) throws IOException;
    }

    private final LocalRequests requests;

    CameraPairingMotorola(LocalRequests requests) {
        this.requests = requests;
    }

    static boolean matchesHotspot(String ssid, String bssid) {
        final var match = HOTSPOT.matcher(ssid);
        if (!match.matches() || !bssid.matches("(?i)00:0a:e2(?::[0-9a-f]{2}){3}")) return false;
        return bssid.substring(9).replace(":", "").equalsIgnoreCase(match.group(1));
    }

    void inspect() throws CameraPairingOnvif.PairingException {
        final var response = read("get_version");
        if (!text(response).equals("get_version: " + VERSION)) throw error("motorolaProfile");
    }

    CameraPairingOnvif.Outcome configure(String ssid, String password)
            throws CameraPairingOnvif.PairingException {
        // This legacy firmware receives configuration as a single URL argument. Accept only
        // a conservative subset of WPA2 passphrases here, without shell or URL delimiters.
        if (!ssid.matches("[A-Za-z0-9 ._\\-]{1,32}") || ssid.trim().isEmpty()
                || !password.matches("[A-Za-z0-9 ._\\-]{8,63}")) {
            throw error("motorolaWifiFormat");
        }
        // Reconfirm the profile and that the camera can actually see the selected network.
        // The home password has not been sent at this point.
        inspect();
        final var available = read("get_rt_list");
        if (!hasNetwork(available.body(), ssid)) throw error("motorolaHomeNetwork");

        ensureActive();
        final CameraPairingOnvif.Reply saved;
        try {
            // Length-prefixed WLAN fields. Zero lengths omit both optional account fields.
            final String payload = String.format(Locale.ROOT, "100200%03d%02d00000000000%s%s",
                    ssid.length(), password.length(), ssid, password);
            saved = requests.get(COMMAND + "setup_wireless_save&setup="
                    + URLEncoder.encode(payload, "UTF-8"));
        } catch (IOException lostReply) {
            return CameraPairingOnvif.Outcome.UNCONFIRMED;
        }
        if (saved.status() >= 400 && saved.status() < 500) throw error("motorolaWifiRejected");
        if (saved.status() != 200) return CameraPairingOnvif.Outcome.UNCONFIRMED;
        final var ack = ACK.matcher(text(saved));
        if (!ack.matches()) return CameraPairingOnvif.Outcome.UNCONFIRMED;
        if (!ack.group(1).equals("0")) throw error("motorolaWifiRejected");

        ensureActive();
        try {
            final var restart = requests.get(COMMAND + "restart_system");
            if (restart.status() == 200 && text(restart).equals("restart_system: 0")) {
                return CameraPairingOnvif.Outcome.ACCEPTED;
            }
        } catch (IOException lostReply) {
            // The hotspot can disappear as the camera restarts. Look for it on home Wi-Fi.
        }
        return CameraPairingOnvif.Outcome.UNCONFIRMED;
    }

    private CameraPairingOnvif.Reply read(String command) throws CameraPairingOnvif.PairingException {
        ensureActive();
        try {
            final var reply = requests.get(COMMAND + command);
            if (reply.status() == 200) return reply;
        } catch (IOException unavailable) {
            // Do not surface the device's response or request URL in errors or logs.
        }
        throw error("motorolaUnavailable");
    }

    private static String text(CameraPairingOnvif.Reply response) {
        return new String(response.body(), StandardCharsets.UTF_8).trim();
    }

    private static boolean hasNetwork(byte[] bytes, String ssid) {
        final String body = new String(bytes, StandardCharsets.UTF_8);
        // Use the same XML restrictions on Android and the test JVM.
        if (body.contains("<!DOCTYPE") || body.contains("<!ENTITY")) return false;
        try {
            final var xml = DocumentBuilderFactory.newInstance();
            xml.setExpandEntityReferences(false);
            final var parser = xml.newDocumentBuilder();
            parser.setErrorHandler(new DefaultHandler());
            parser.setEntityResolver((publicId, systemId) -> {
                throw new SAXException("External entities not allowed");
            });
            final var root = parser.parse(new InputSource(new StringReader(body))).getDocumentElement();
            final boolean compact = root.getTagName().equals("wl");
            if (!compact && !root.getTagName().equals("wifi_list")) return false;
            final String entryName = compact ? "w" : "wifi";
            final String ssidName = compact ? "s" : "ssid";
            for (Node node = root.getFirstChild(); node != null; node = node.getNextSibling()) {
                if (!(node instanceof Element entry) || !entryName.equals(entry.getTagName())) continue;
                for (Node field = entry.getFirstChild(); field != null; field = field.getNextSibling()) {
                    if (field instanceof Element element && element.getTagName().equals(ssidName)
                            && onlyText(element).equals(ssid)) return true;
                }
            }
        } catch (Exception malformed) {
            // A malformed list or a web page is never trusted as evidence of the home network.
        }
        return false;
    }

    private static String onlyText(Element element) {
        final var value = new StringBuilder();
        for (Node node = element.getFirstChild(); node != null; node = node.getNextSibling()) {
            if (node.getNodeType() != Node.TEXT_NODE && node.getNodeType() != Node.CDATA_SECTION_NODE) {
                return "";
            }
            value.append(node.getNodeValue());
            if (value.length() > 32) return "";
        }
        return value.toString();
    }

    private static void ensureActive() throws CameraPairingOnvif.PairingException {
        if (Thread.currentThread().isInterrupted()) throw error("cancelled");
    }

    private static CameraPairingOnvif.PairingException error(String code) {
        return new CameraPairingOnvif.PairingException(code);
    }
}
