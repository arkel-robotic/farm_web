<?php
/**
 * Copy this file to smtp_config.php and fill values.
 * Keep smtp_config.php private (do not commit it).
 */
$TO_EMAIL = "you@example.com";

$SMTP = [
  "host" => "smtp.gmail.com",
  "port" => 587, // 587 STARTTLS, 465 implicit TLS
  "user" => "you@example.com",
  "pass" => "YOUR_APP_PASSWORD",
  "from_email" => "you@example.com",
  "from_name" => "FarmAid Website",
];
