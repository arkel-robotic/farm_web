\
<?php
declare(strict_types=1);

/**
 * File: send.php
 *
 * Contact form email handler for FarmAid.
 *
 * ✅ Works with AJAX (returns JSON) and classic POST (redirect).
 * ✅ Can send using either:
 *    - SMTP (recommended, reliable) via env vars or smtp_config.php
 *    - mail() fallback (may fail on many hosts / always fails locally without MTA)
 *
 * Configure (pick ONE method):
 *
 * A) SMTP via env vars (recommended):
 *    TO_EMAIL=you@example.com
 *    SMTP_HOST=smtp.gmail.com
 *    SMTP_PORT=587
 *    SMTP_USER=you@example.com
 *    SMTP_PASS=your_app_password
 *    FROM_EMAIL=you@example.com
 *    FROM_NAME=FarmAid Website
 *
 * B) smtp_config.php (shared hosting):
 *    Copy smtp_config.sample.php -> smtp_config.php and fill values.
 */

const SUBJECT_PREFIX = "[FarmAid] Kontakt";
const LOG_DIR = __DIR__ . "/logs";
const LOG_FILE = __DIR__ . "/logs/contact.log";

function wants_json(): bool {
  $accept = (string)($_SERVER["HTTP_ACCEPT"] ?? "");
  $xhr = strtolower((string)($_SERVER["HTTP_X_REQUESTED_WITH"] ?? ""));
  return str_contains($accept, "application/json") || $xhr === "xmlhttprequest";
}

function respond(bool $ok, string $message, int $statusCode = 200): void {
  if (wants_json()) {
    http_response_code($ok ? 200 : $statusCode);
    header("Content-Type: application/json; charset=UTF-8");
    echo json_encode(["ok" => $ok, "message" => $message], JSON_UNESCAPED_UNICODE);
    exit;
  }

  $status = $ok ? "1" : "0";
  $target = "index.html#contact";
  $sep = (str_contains($target, "?")) ? "&" : "?";
  header("Location: {$target}{$sep}sent={$status}");
  exit;
}

function ensure_logs(): void {
  if (!is_dir(LOG_DIR)) {
    @mkdir(LOG_DIR, 0755, true);
  }
}

function log_line(string $line): void {
  ensure_logs();
  $ts = (new DateTimeImmutable("now"))->format("Y-m-d H:i:s");
  @file_put_contents(LOG_FILE, "[{$ts}] {$line}\n", FILE_APPEND);
}

function cfg(string $key, string $default = ""): string {
  $v = getenv($key);
  if ($v === false) return $default;
  return trim((string)$v);
}


function encode_header(string $value): string {
  $trimmed = trim($value);
  if ($trimmed === "") return "";
  return "=?UTF-8?B?" . base64_encode($trimmed) . "?=";
}

/**
 * Minimal SMTP client (AUTH LOGIN) with STARTTLS/SSL.
 * Returns [ok(bool), error(string)].
 */
function smtp_send(array $smtp, string $toEmail, string $subject, string $body, string $replyTo): array {
  $host = (string)($smtp["host"] ?? "");
  $port = (int)($smtp["port"] ?? 587);
  $user = (string)($smtp["user"] ?? "");
  $pass = (string)($smtp["pass"] ?? "");
  $fromEmail = (string)($smtp["from_email"] ?? $user);
  $fromName = (string)($smtp["from_name"] ?? "FarmAid Website");

  if ($host === "" || $user === "" || $pass === "" || $fromEmail === "" || $toEmail === "") {
    return [false, "SMTP config e paplotë."];
  }

  $useImplicitTls = ($port === 465);
  $remote = ($useImplicitTls ? "ssl://" : "") . $host . ":" . $port;

  $errno = 0;
  $errstr = "";
  $fp = @stream_socket_client($remote, $errno, $errstr, 12, STREAM_CLIENT_CONNECT);
  if (!$fp) return [false, "SMTP connect failed: {$errstr} ({$errno})"];

  stream_set_timeout($fp, 12);

  $read = function() use ($fp): string {
    $out = "";
    while (!feof($fp)) {
      $line = (string)fgets($fp, 515);
      $out .= $line;
      if (preg_match("/^\d{3}\s/", $line)) break;
      if ($line === "") break;
    }
    return $out;
  };

  $send = function(string $cmd) use ($fp): void {
    fwrite($fp, $cmd . "\r\n");
  };

  $expect = function(string $resp, array $codes, string $step) use ($read): array {
    $r = $read();
    $code = (int)substr(trim($r), 0, 3);
    if (!in_array($code, $codes, true)) {
      return [false, "{$step} failed: {$r}"];
    }
    return [true, $r];
  };

  $greeting = $read();
  if (!preg_match("/^220 /", $greeting)) {
    fclose($fp);
    return [false, "SMTP greeting failed: {$greeting}"];
  }

  $send("EHLO farmaid.local");
  [$ok, $msg] = $expect("", [250], "EHLO");
  if (!$ok) {
    fclose($fp);
    return [false, $msg];
  }

  // STARTTLS if not implicit TLS.
  if (!$useImplicitTls) {
    $send("STARTTLS");
    [$ok2, $msg2] = $expect("", [220], "STARTTLS");
    if (!$ok2) {
      fclose($fp);
      return [false, $msg2];
    }
    $cryptoOk = @stream_socket_enable_crypto($fp, true, STREAM_CRYPTO_METHOD_TLS_CLIENT);
    if ($cryptoOk !== true) {
      fclose($fp);
      return [false, "TLS negotiation failed."];
    }
    $send("EHLO farmaid.local");
    [$ok3, $msg3] = $expect("", [250], "EHLO after TLS");
    if (!$ok3) {
      fclose($fp);
      return [false, $msg3];
    }
  }

  // AUTH LOGIN
  $send("AUTH LOGIN");
  [$ok4, $msg4] = $expect("", [334], "AUTH");
  if (!$ok4) {
    fclose($fp);
    return [false, $msg4];
  }

  $send(base64_encode($user));
  [$ok5, $msg5] = $expect("", [334], "AUTH user");
  if (!$ok5) {
    fclose($fp);
    return [false, $msg5];
  }

  $send(base64_encode($pass));
  [$ok6, $msg6] = $expect("", [235], "AUTH pass");
  if (!$ok6) {
    fclose($fp);
    return [false, $msg6];
  }

  $send("MAIL FROM:<{$fromEmail}>");
  [$ok7, $msg7] = $expect("", [250], "MAIL FROM");
  if (!$ok7) {
    fclose($fp);
    return [false, $msg7];
  }

  $send("RCPT TO:<{$toEmail}>");
  [$ok8, $msg8] = $expect("", [250, 251], "RCPT TO");
  if (!$ok8) {
    fclose($fp);
    return [false, $msg8];
  }

  $send("DATA");
  [$ok9, $msg9] = $expect("", [354], "DATA");
  if (!$ok9) {
    fclose($fp);
    return [false, $msg9];
  }

  $encodedSubject = "=?UTF-8?B?" . base64_encode($subject) . "?=";

  $headers = [];
  $headers[] = "From: " . encode_header($fromName) . " <{$fromEmail}>";
  $headers[] = "To: <{$toEmail}>";
  $headers[] = "Reply-To: {$replyTo}";
  $headers[] = "Subject: {$encodedSubject}";
  $headers[] = "MIME-Version: 1.0";
  $headers[] = "Content-Type: text/plain; charset=UTF-8";
  $headers[] = "Content-Transfer-Encoding: 8bit";

  $data = implode("\r\n", $headers) . "\r\n\r\n" . $body;
  // Dot-stuffing
  $data = preg_replace("/\r\n\./", "\r\n..", $data);
  $send($data . "\r\n.");
  [$ok10, $msg10] = $expect("", [250], "DATA end");
  $send("QUIT");
  fclose($fp);

  if (!$ok10) return [false, $msg10];
  return [true, ""];
}

if (($_SERVER["REQUEST_METHOD"] ?? "") !== "POST") {
  respond(false, "Method not allowed.", 405);
}

// Honeypot (bots).
$honeypot = trim((string)($_POST["website"] ?? ""));
if ($honeypot !== "") {
  respond(true, "U dërgua me sukses.");
}

$name = trim((string)($_POST["name"] ?? ""));
$email = trim((string)($_POST["email"] ?? ""));
$message = trim((string)($_POST["message"] ?? ""));

if ($name === "" || $email === "" || $message === "") {
  respond(false, "Plotëso të gjitha fushat.", 422);
}

if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
  respond(false, "Email nuk është valid.", 422);
}

// Load optional smtp_config.php
$smtpFile = __DIR__ . "/smtp_config.php";
$SMTP = [
  "host" => cfg("SMTP_HOST"),
  "port" => (int)(cfg("SMTP_PORT", "587")),
  "user" => cfg("SMTP_USER"),
  "pass" => cfg("SMTP_PASS"),
  "from_email" => cfg("FROM_EMAIL"),
  "from_name" => cfg("FROM_NAME", "FarmAid Website"),
];
$TO_EMAIL = cfg("TO_EMAIL");

if (is_file($smtpFile)) {
  /** @noinspection PhpIncludeInspection */
  require $smtpFile; // may override $SMTP/$TO_EMAIL
}

$TO_EMAIL = $TO_EMAIL !== "" ? $TO_EMAIL : (string)($TO_EMAIL ?? "");
if ($TO_EMAIL === "" || str_contains($TO_EMAIL, "YOUR_EMAIL_HERE")) {
  log_line("CONFIG missing TO_EMAIL");
  respond(false, "Konfiguro TO_EMAIL te send.php (ose env var / smtp_config.php).", 500);
}

// Prevent header injection.
$emailSafe = preg_replace("/[\r\n]+/", " ", $email);
$nameSafe = preg_replace("/[\r\n]+/", " ", $name);

$subject = SUBJECT_PREFIX . " — " . $nameSafe;
$sentAt = (new DateTimeImmutable("now", new DateTimeZone("UTC")))->format(DateTimeInterface::ATOM);

$body = "Emri: {$nameSafe}\n";
$body .= "Email: {$emailSafe}\n";
$body .= "Dërguar: {$sentAt} (UTC)\n\n";
$body .= $message . "\n";

$replyTo = $emailSafe;

// Prefer SMTP if configured.
if (!empty($SMTP["host"]) && !empty($SMTP["user"]) && !empty($SMTP["pass"])) {
  [$okSmtp, $errSmtp] = smtp_send($SMTP, $TO_EMAIL, $subject, $body, $replyTo);
  if ($okSmtp) {
    log_line("SMTP OK from={$emailSafe}");
    respond(true, "U dërgua me sukses.");
  }
  log_line("SMTP FAIL from={$emailSafe} err=" . trim($errSmtp));
  respond(false, "Nuk u dërgua dot. SMTP error: " . preg_replace("/\s+/", " ", trim($errSmtp)), 500);
}

// Fallback to mail()
$domain = $_SERVER["SERVER_NAME"] ?? "localhost";
$fromEmail = $SMTP["from_email"] ?: "no-reply@{$domain}";
$fromName = $SMTP["from_name"] ?: "FarmAid Website";

$headers = [
  "From: " . encode_header($fromName) . " <{$fromEmail}>",
  "Reply-To: {$replyTo}",
  "Content-Type: text/plain; charset=UTF-8",
];

// Some hosts need Return-Path (-f).
$extra = "-f {$fromEmail}";

$ok = @mail($TO_EMAIL, $subject, $body, implode("\r\n", $headers), $extra);

if ($ok) {
  log_line("MAIL OK from={$emailSafe}");
  respond(true, "U dërgua me sukses.");
}

log_line("MAIL FAIL from={$emailSafe}");
respond(false, "Nuk u dërgua dot. (mail() dështoi — përdor SMTP për siguri)", 500);
