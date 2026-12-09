<?php
/**
 * VW Impex form handler  (POST /api/form)  - quote form + contact form.
 * Runs under PHP-FPM (>= 7.4) behind nginx/Apache. NOT inside the web root (deploy.sh only syncs public/).
 * Needs no extensions beyond core (own SMTP client, CSV log, file based rate limit).
 *
 * Flow:  honeypot filled -> pretend success, store nothing
 *        rate limit per IP -> error=rate
 *        validate          -> error=invalid&fields=a,b
 *        append lead to CSV (outside web root)  -> then e-mail it via SMTP
 *        303 /thank-you   (SMTP down but CSV written = still success: the lead is not lost, error_log has the reason)
 *        error: 303 back to the form with ?error=<code>; the page JS refills the typed data from sessionStorage.
 * Settings: env file (NOT committed), default /etc/vwimpex/form.env, see deploy/form/form.env.example.
 */
declare(strict_types=1);

const FORMS = [   // field => [label, required, max length, type]
    'quote' => ['path' => '/getQuote', 'fields' => [
        'product_name' => ['Product', 1, 200, 'text'], 'quantity' => ['Quantity', 1, 10, 'int'], 'message' => ['Message', 1, 4000, 'multi'],
        'items' => ['Items', 0, 12000, 'multi'], 'items_json' => ['Items (JSON)', 0, 20000, 'text'],
        'first_name' => ['First name', 1, 80, 'text'], 'last_name' => ['Last name', 1, 80, 'text'],
        'email' => ['Email', 1, 254, 'email'], 'phone_number' => ['Phone', 1, 30, 'phone'],
        'company_name' => ['Company', 0, 150, 'text'], 'company_registration_number' => ['Company reg. no.', 0, 60, 'text'],
        'address' => ['Address', 1, 300, 'text'], 'city' => ['City', 1, 100, 'text'], 'postal_code' => ['Postal code', 1, 20, 'text'], 'country' => ['Country', 1, 80, 'text'],
    ]],
    'contact' => ['path' => '/contact-us', 'fields' => [
        'name' => ['Name', 1, 120, 'text'], 'email' => ['Email', 1, 254, 'email'], 'phone_number' => ['Phone', 1, 30, 'phone'],
        'country' => ['Country', 1, 80, 'text'], 'message' => ['Message', 1, 4000, 'multi'],
    ]],
];
const CSV_COLS = ['time', 'ip', 'form', 'product_name', 'quantity', 'name', 'first_name', 'last_name', 'email', 'phone_number', 'company_name',
    'company_registration_number', 'address', 'city', 'postal_code', 'country', 'message', 'items', 'referer', 'user_agent'];

function cfg(): array {
    static $c = null;
    if ($c === null) {
        $file = getenv('VW_FORM_ENV') ?: '/etc/vwimpex/form.env';
        $c = is_readable($file) ? (parse_ini_file($file, false, INI_SCANNER_RAW) ?: []) : [];
        $c += ['MAIL_TO' => '', 'MAIL_FROM' => '', 'SMTP_HOST' => '', 'SMTP_PORT' => '587', 'SMTP_SECURE' => 'tls', 'SMTP_USER' => '', 'SMTP_PASS' => '',
            'LEADS_CSV' => '/var/lib/vwimpex/leads.csv', 'RATE_DIR' => sys_get_temp_dir() . '/vwimpex-form-rate', 'RATE_MAX' => '5', 'RATE_WINDOW' => '600'];
    }
    return $c;
}
function done(string $to): void { header('Location: ' . $to, true, 303); header('Cache-Control: no-store'); exit; }
function fail(string $form, string $code, array $fields = []): void {
    $path = FORMS[$form]['path'] ?? '/getQuote';
    $q = ['error' => $code];
    if ($fields) $q['fields'] = implode(',', $fields);
    if ($form === 'quote' && isset($_POST['product_name'])) $q['product'] = clean((string)$_POST['product_name'], 200);   // keeps the ?product= prefill even without JS
    done($path . '?' . http_build_query($q));
}
function ulen(string $s): int { return preg_match_all('/./su', $s) ?: 0; }
function clean(string $s, int $max, bool $multi = false): string {
    $s = str_replace("\r\n", "\n", $s);
    $s = preg_replace($multi ? '/[^\P{C}\n\t]/u' : '/\p{C}+/u', ' ', $s) ?? '';   // control chars out (also kills header injection)
    $s = trim($s);
    return ulen($s) > $max ? (string)preg_replace('/^(.{' . $max . '}).*$/su', '$1', $s) : $s;
}
function rate_limited(string $ip): bool {
    $c = cfg(); $dir = $c['RATE_DIR']; $max = (int)$c['RATE_MAX']; $win = (int)$c['RATE_WINDOW'];
    if (!is_dir($dir) && !@mkdir($dir, 0700, true) && !is_dir($dir)) return false;   // fail open: never block leads because of a broken tmp dir
    $fh = @fopen($dir . '/' . sha1($ip), 'c+'); if (!$fh) return false;
    flock($fh, LOCK_EX);
    $now = time(); $t = array_filter(array_map('intval', explode(',', (string)stream_get_contents($fh))), fn($x) => $x > $now - $win);
    $limited = count($t) >= $max;
    if (!$limited) $t[] = $now;
    ftruncate($fh, 0); rewind($fh); fwrite($fh, implode(',', $t)); fclose($fh);
    if (random_int(1, 200) === 1) foreach (glob($dir . '/*') ?: [] as $f) if (filemtime($f) < $now - $win) @unlink($f);   // housekeeping
    return $limited;
}
function csv_cell(string $v): string {
    if (preg_match('/^\+[0-9][0-9 ()\-.]*$/', $v)) return $v;   // international phone number, not a formula
    return preg_match('/^[=+\-@\t]/', $v) ? "'" . $v : $v;
}   // spreadsheet formula injection
function log_lead(array $row): bool {
    $file = cfg()['LEADS_CSV']; $dir = dirname($file);
    if (!is_dir($dir) && !@mkdir($dir, 0750, true) && !is_dir($dir)) return false;
    $fh = @fopen($file, 'ab'); if (!$fh) return false;
    flock($fh, LOCK_EX);
    clearstatcache(true, $file);
    if (filesize($file) === 0) fputcsv($fh, CSV_COLS);
    fputcsv($fh, array_map(fn($k) => csv_cell((string)($row[$k] ?? '')), CSV_COLS));
    fflush($fh); flock($fh, LOCK_UN); fclose($fh);
    return true;
}
function mime_word(string $s): string {   // RFC 2047, split on character boundaries
    if (preg_match('/^[\x20-\x7e]*$/', $s)) return $s;
    $out = []; $cur = '';
    foreach (preg_split('//u', $s, -1, PREG_SPLIT_NO_EMPTY) as $ch) { if (strlen($cur . $ch) > 42) { $out[] = $cur; $cur = ''; } $cur .= $ch; }
    if ($cur !== '') $out[] = $cur;
    return implode("\r\n ", array_map(fn($p) => '=?UTF-8?B?' . base64_encode($p) . '?=', $out));
}
function smtp_send(string $to, string $subject, string $body, string $replyTo): void {
    $c = cfg();
    if ($c['SMTP_HOST'] === '' || $c['MAIL_TO'] === '' || $c['MAIL_FROM'] === '') throw new RuntimeException('SMTP_HOST / MAIL_TO / MAIL_FROM not configured');
    $secure = strtolower($c['SMTP_SECURE']);
    $s = @stream_socket_client(($secure === 'ssl' ? 'ssl://' : 'tcp://') . $c['SMTP_HOST'] . ':' . $c['SMTP_PORT'], $en, $es, 15);
    if (!$s) throw new RuntimeException("connect failed: $es");
    stream_set_timeout($s, 20);
    $read = function () use ($s): array {
        $code = 0; $text = '';
        while (($l = fgets($s, 1024)) !== false) { $text .= $l; $code = (int)substr($l, 0, 3); if (isset($l[3]) && $l[3] === ' ') break; }
        return [$code, $text];
    };
    $cmd = function (string $line, array $ok) use ($s, $read): string {
        fwrite($s, $line . "\r\n"); [$code, $text] = $read();
        if (!in_array($code, $ok, true)) throw new RuntimeException('SMTP ' . (stripos($line, 'AUTH') === 0 ? 'AUTH' : strtok($line, ' ')) . " -> $code " . trim($text));
        return $text;
    };
    [$code] = $read(); if ($code !== 220) throw new RuntimeException("SMTP greeting $code");
    $host = gethostname() ?: 'localhost';
    $cmd("EHLO $host", [250]);
    if ($secure === 'tls') {
        $cmd('STARTTLS', [220]);
        if (!stream_socket_enable_crypto($s, true, STREAM_CRYPTO_METHOD_TLS_CLIENT)) throw new RuntimeException('STARTTLS failed');
        $cmd("EHLO $host", [250]);
    }
    if ($c['SMTP_USER'] !== '') $cmd('AUTH PLAIN ' . base64_encode("\0" . $c['SMTP_USER'] . "\0" . $c['SMTP_PASS']), [235]);
    $addr = fn(string $a) => '<' . preg_replace('/[<>\r\n\s]/', '', $a) . '>';
    $cmd('MAIL FROM:' . $addr($c['MAIL_FROM']), [250]);
    foreach (preg_split('/[\s,;]+/', $to, -1, PREG_SPLIT_NO_EMPTY) as $r) $cmd('RCPT TO:' . $addr($r), [250, 251]);
    $cmd('DATA', [354]);
    $h = ['Date: ' . date('r'), 'From: VW Impex website ' . $addr($c['MAIL_FROM']), 'To: ' . $to, 'Subject: ' . mime_word($subject),
        'Message-ID: <' . bin2hex(random_bytes(8)) . '@' . preg_replace('/^.*@/', '', $c['MAIL_FROM']) . '>', 'MIME-Version: 1.0',
        'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64', 'Auto-Submitted: auto-generated'];
    if ($replyTo !== '') $h[] = 'Reply-To: ' . $addr($replyTo);
    fwrite($s, implode("\r\n", $h) . "\r\n\r\n" . chunk_split(base64_encode($body), 76, "\r\n") . ".\r\n");
    [$code, $text] = $read(); if ($code !== 250) throw new RuntimeException("SMTP DATA -> $code " . trim($text));
    @fwrite($s, "QUIT\r\n"); fclose($s);
}

// ---------------------------------------------------------------- request
if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') { http_response_code(405); header('Allow: POST'); exit('POST only'); }
$ip = $_SERVER['REMOTE_ADDR'] ?? '0.0.0.0';
$form = (string)($_POST['form'] ?? '');
if (!isset(FORMS[$form])) { http_response_code(400); exit('Unknown form'); }

if (trim((string)($_POST['company_website'] ?? '')) !== '') done('/thank-you');         // honeypot: look successful, store nothing
if (rate_limited($ip)) fail($form, 'rate');

$lead = []; $bad = [];
foreach (FORMS[$form]['fields'] as $name => [$label, $req, $max, $type]) {
    $raw = $_POST[$name] ?? '';
    $v = is_string($raw) ? clean($raw, $max + 1, $type === 'multi') : '';
    if ($v === '') { if ($req) $bad[] = $name; $lead[$name] = ''; continue; }
    if (ulen($v) > $max) { $bad[] = $name; continue; }
    if ($type === 'email' && !filter_var($v, FILTER_VALIDATE_EMAIL)) $bad[] = $name;
    if ($type === 'phone' && !preg_match('/^\+?[0-9][0-9 ()\-.]{3,28}[0-9]$/', $v)) $bad[] = $name;
    if ($type === 'int' && !(ctype_digit($v) && (int)$v >= 1 && (int)$v <= 100000000)) $bad[] = $name;
    $lead[$name] = $v;
}
if ($bad) fail($form, 'invalid', array_unique($bad));

$lead += ['time' => gmdate('c'), 'ip' => $ip, 'form' => $form,
    'referer' => clean((string)($_SERVER['HTTP_REFERER'] ?? ''), 500), 'user_agent' => clean((string)($_SERVER['HTTP_USER_AGENT'] ?? ''), 250)];

$logged = log_lead($lead);
if (!$logged) error_log('vwimpex-form: CANNOT WRITE ' . cfg()['LEADS_CSV']);

$title = $form === 'quote' ? 'Quote request: ' . $lead['product_name'] . ' x ' . $lead['quantity'] : 'Contact message from ' . $lead['name'];
$body = '';
foreach (FORMS[$form]['fields'] as $name => [$label]) if ($lead[$name] !== '') $body .= $label . ': ' . ($name === 'message' ? "\n" . $lead[$name] . "\n" : $lead[$name]) . "\n";
$body .= "\nPage: " . $lead['referer'] . "\nIP: $ip   Time (UTC): " . $lead['time'] . "\n";
$mailed = true;
try { smtp_send(cfg()['MAIL_TO'], '[VW Impex] ' . clean($title, 150), $body, $lead['email']); }
catch (Throwable $e) { $mailed = false; error_log('vwimpex-form: mail failed: ' . $e->getMessage()); }

if (!$logged && !$mailed) fail($form, 'server');   // lead would be lost -> tell the visitor, page refills their data
done('/thank-you');
