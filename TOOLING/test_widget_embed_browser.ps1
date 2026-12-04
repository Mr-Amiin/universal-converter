# Phase 5 browser smoke test v1.1: conditional panels, live currency CORS, and third-party iframe host.
# Run from the repository root: powershell -NoProfile -ExecutionPolicy Bypass -File .\TOOLING\test_widget_embed_browser.ps1
# This test uses a temporary copy and a local HTTP server. It does not modify the working tree.
[CmdletBinding()]
param(
    [string]$SiteRoot = '',
    [switch]$SkipCurrencyNetwork
)

$ErrorActionPreference = 'Stop'
if ([string]::IsNullOrWhiteSpace($SiteRoot)) {
    $scriptPath = $PSCommandPath
    if ([string]::IsNullOrWhiteSpace($scriptPath)) { $scriptPath = $MyInvocation.MyCommand.Path }
    if ([string]::IsNullOrWhiteSpace($scriptPath)) { throw 'Could not determine the browser-test script path. Supply -SiteRoot explicitly.' }
    $scriptDirectory = Split-Path -Parent $scriptPath
    $SiteRoot = Split-Path -Parent $scriptDirectory
}
$SiteRoot = [IO.Path]::GetFullPath($SiteRoot)
$WidgetRoot = Join-Path $SiteRoot 'widget'
if (-not (Test-Path (Join-Path $WidgetRoot 'embed.v1.js'))) { throw "Phase 5 widget files not found under $WidgetRoot" }

# Discover Edge or Chrome.
$browserPath = $null
$command = Get-Command msedge.exe -ErrorAction SilentlyContinue
if ($command) { $browserPath = $command.Source }
if (-not $browserPath) {
    $command = Get-Command chrome.exe -ErrorAction SilentlyContinue
    if ($command) { $browserPath = $command.Source }
}
$candidates = @(
    (Join-Path $env:ProgramFiles 'Microsoft\Edge\Application\msedge.exe'),
    (Join-Path ${env:ProgramFiles(x86)} 'Microsoft\Edge\Application\msedge.exe'),
    (Join-Path $env:ProgramFiles 'Google\Chrome\Application\chrome.exe'),
    (Join-Path ${env:ProgramFiles(x86)} 'Google\Chrome\Application\chrome.exe')
) | Where-Object { $_ -and (Test-Path $_) }
if (-not $browserPath -and $candidates.Count -gt 0) { $browserPath = $candidates[0] }
if (-not $browserPath) {
    throw 'Microsoft Edge or Google Chrome was not found. Install either browser or add its executable to PATH.'
}

# Python's standard-library HTTP server is sufficient; all files are served from a disposable copy.
$pythonCommand = Get-Command py.exe -ErrorAction SilentlyContinue
$pythonMode = 'py'
if (-not $pythonCommand) {
    $pythonCommand = Get-Command python.exe -ErrorAction SilentlyContinue
    $pythonMode = 'python'
}
if (-not $pythonCommand) { throw 'Python 3 (py.exe or python.exe) is required for the temporary local HTTP server.' }

$tempRoot = Join-Path ([IO.Path]::GetTempPath()) ('uc-widget-phase5-browser-' + [Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $tempRoot | Out-Null
$server = $null
$failed = $false
$results = New-Object System.Collections.Generic.List[string]

function Invoke-BrowserDump {
    param(
        [string]$Url,
        [int]$Width,
        [string]$Name,
        [switch]$Dark,
        [int]$VirtualBudget = 14000
    )
    $profile = Join-Path $tempRoot ('profile-' + $Name)
    $browserArgs = @(
        '--headless=new', '--disable-gpu', '--no-first-run', '--disable-extensions',
        '--dump-dom', "--timeout=90000",
        "--virtual-time-budget=$VirtualBudget", "--window-size=$Width,1200",
        "--user-data-dir=`"$profile`"", $Url
    )
    if ($Dark) { $browserArgs = $browserArgs[0..($browserArgs.Count - 2)] + @('--force-dark-mode', $browserArgs[-1]) }
    # Edge/Chrome can write diagnostic text to stderr even when --dump-dom succeeds.
    # Capture both native streams separately; only process exit status and page report decide PASS.
    $stdoutPath = Join-Path $tempRoot ('browser-' + $Name + '.stdout.html')
    $stderrPath = Join-Path $tempRoot ('browser-' + $Name + '.stderr.txt')
    $browserProcess = Start-Process -FilePath $browserPath -ArgumentList $browserArgs -PassThru -Wait `
        -RedirectStandardOutput $stdoutPath -RedirectStandardError $stderrPath
    $exitCode = $browserProcess.ExitCode
    $output = ''
    $stderrOutput = ''
    if (Test-Path $stdoutPath) { $output = [IO.File]::ReadAllText($stdoutPath) }
    if (Test-Path $stderrPath) { $stderrOutput = [IO.File]::ReadAllText($stderrPath) }

    $reportMatch = [regex]::Match($output, '<pre id="report">(?<report>.*?)</pre>', [Text.RegularExpressions.RegexOptions]::Singleline)
    $pageReport = if ($reportMatch.Success) { $reportMatch.Groups['report'].Value } else { 'No browser page report was emitted.' }
    if ($exitCode -ne 0 -or $output -notmatch 'data-test-status="PASS"') {
        $tail = $output.Substring([Math]::Max(0, $output.Length - 2600))
        $stderrTail = $stderrOutput.Substring([Math]::Max(0, $stderrOutput.Length - 1400))
        throw "Browser run '$Name' failed. Exit code: $exitCode`nPage report: $pageReport`nHTML output tail: $tail`nEdge stderr tail: $stderrTail"
    }
    $results.Add("PASS $Name (viewport ${Width}px$(if ($Dark) { ', dark theme' } else { ', default theme' }))")
}

try {
    Copy-Item -Path $WidgetRoot -Destination (Join-Path $tempRoot 'widget') -Recurse

    $directFixture = @'
<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Widget browser test</title><style>html,body{margin:0;padding:0}#widgetFrame{display:block;width:100%;height:1050px;border:0}</style></head><body>
<iframe id="widgetFrame" title="Widget browser test frame" src="http://127.0.0.1:__PORT__/widget/?v=5.1.0"></iframe>
<pre id="report">RUNNING</pre>
<script>
(async function () {
  const report = document.getElementById('report');
  const checks = [];
  const add = (name, ok, detail) => checks.push({ name, ok: !!ok, detail: detail || '' });
  const waitFor = async (predicate, timeoutMs) => {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      try { if (predicate()) return true; } catch (_) {}
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    return false;
  };
  try {
    const frame = document.getElementById('widgetFrame');
    const loaded = await waitFor(() => frame.contentDocument && frame.contentDocument.getElementById('ucWidget'), 10000);
    add('iframe document loaded', loaded);
    if (!loaded) throw new Error('The widget iframe did not load its document.');
    const doc = frame.contentDocument;
    const ready = await waitFor(() => {
      const root = doc.getElementById('ucWidget');
      return root && root.getAttribute('aria-busy') === 'false' && doc.getElementById('categorySelect').options.length === 27;
    }, 10000);
    add('27 categories initialized', ready);
    if (!ready) throw new Error('Widget initialization did not complete with 27 categories.');
    add('no horizontal overflow', doc.documentElement.scrollWidth <= frame.contentWindow.innerWidth + 1,
      'document scrollWidth=' + doc.documentElement.scrollWidth + ', viewport=' + frame.contentWindow.innerWidth);
    add('no ad or analytics script', !doc.querySelector('script[src*="adsense"],script[src*="analytics"],script[src*="googletagmanager"]'));
    add('noindex meta present', !!doc.querySelector('meta[name="robots"][content~="noindex"]'));
    add('theme preference is inherited by iframe', frame.contentWindow.matchMedia('(prefers-color-scheme: dark)').matches === window.matchMedia('(prefers-color-scheme: dark)').matches);
    const embedPanel = doc.getElementById('embedPanel');
    const widgetFooter = doc.querySelector('.widget-footer');
    add('embed instructions appear directly below the converter', !!embedPanel && !!widgetFooter && embedPanel.nextElementSibling === widgetFooter);
    add('copyable loader snippet is present', !!doc.getElementById('embedLoaderCode') && doc.getElementById('embedLoaderCode').textContent.includes('embed.v1.js?v=1.1.0'));
    add('direct iframe snippet is present', !!doc.getElementById('embedIframeCode') && doc.getElementById('embedIframeCode').textContent.includes('/widget/?v=5.1.0'));
    add('both copy buttons are present', !!doc.querySelector('[data-copy-target="embedLoaderCode"]') && !!doc.querySelector('[data-copy-target="embedIframeCode"]'));
    if (new URLSearchParams(location.search).get('currency') === '1') {
      const select = doc.getElementById('categorySelect');
      const EventType = frame.contentWindow.Event;

      // Electricity context is conditional: exercise the supported voltage -> current cross-family pair.
      select.value = 'electricity';
      select.dispatchEvent(new EventType('change', { bubbles: true }));
      const electricityLoaded = await waitFor(() =>
        !select.disabled && select.value === 'electricity' &&
        !doc.getElementById('electricityFamilyPanel').hidden, 8000);
      add('electricity family selectors initialize', electricityLoaded);
      if (electricityLoaded) {
        const fromFamily = doc.getElementById('fromFamilySelect');
        const toFamily = doc.getElementById('toFamilySelect');
        fromFamily.value = 'voltage';
        fromFamily.dispatchEvent(new EventType('change', { bubbles: true }));
        const currentAllowed = await waitFor(() =>
          Array.from(toFamily.options).some(option => option.value === 'current'), 3000);
        add('voltage-to-current family pair is available', currentAllowed);
        if (currentAllowed) {
          toFamily.value = 'current';
          toFamily.dispatchEvent(new EventType('change', { bubbles: true }));
          const electricityContextReady = await waitFor(() =>
            !doc.getElementById('electricityContextPanel').hidden, 5000);
          add('electricity cross-family context panel renders', electricityContextReady);
        }
      }

      // The crop panel appears only after selecting a flagged bushel unit; select one explicitly.
      select.value = 'agriculture';
      select.dispatchEvent(new EventType('change', { bubbles: true }));
      const agricultureLoaded = await waitFor(() =>
        !select.disabled && select.value === 'agriculture' &&
        !doc.getElementById('familyPanel').hidden, 8000);
      add('agriculture family selector initializes', agricultureLoaded);
      if (agricultureLoaded) {
        const familySelect = doc.getElementById('familySelect');
        const massApplicationAvailable = Array.from(familySelect.options)
          .some(option => option.value === 'mass_application_rate');
        add('agriculture mass-application family is available', massApplicationAvailable);
        if (massApplicationAvailable) {
          familySelect.value = 'mass_application_rate';
          familySelect.dispatchEvent(new EventType('change', { bubbles: true }));
          const fromButton = doc.getElementById('fromButton');
          await waitFor(() => !fromButton.disabled, 3000);
          fromButton.click();
          const search = doc.getElementById('pickerSearch');
          search.value = 'bushel per acre';
          search.dispatchEvent(new EventType('input', { bubbles: true }));
          const cropUnitFound = await waitFor(() =>
            !!doc.querySelector('#pickerResults .picker-option[data-unit-id="bushel_per_acre"]'), 4000);
          const cropUnit = doc.querySelector('#pickerResults .picker-option[data-unit-id="bushel_per_acre"]');
          add('bushel-per-acre unit appears in unit picker', cropUnitFound && !!cropUnit);
          if (cropUnit) {
            cropUnit.click();
            const cropPanelReady = await waitFor(() =>
              !doc.getElementById('cropPanel').hidden &&
              doc.getElementById('cropStandardSelect').options.length === 2, 5000);
            add('agriculture crop-standard panel renders', cropPanelReady);
          }
        }
      }

      // Live currency load: the runtime must validate the remote payload before enabling rates.
      select.value = 'currency';
      select.dispatchEvent(new EventType('change', { bubbles: true }));
      const completed = await waitFor(() => {
        const status = doc.getElementById('currencyStatus');
        return status && status.dataset.kind && status.dataset.kind !== 'loading' && status.textContent.trim();
      }, 18000);
      add('currency request completed', completed);
      if (completed) {
        const status = doc.getElementById('currencyStatus');
        add('currency rates validated in browser', status.dataset.kind === 'ready' || status.dataset.kind === 'warning', status.dataset.kind + ': ' + status.textContent);
        add('Frankfurter attribution rendered', !!doc.querySelector('#currencyMetadata a[href="https://frankfurter.dev"]'));
      }
    }
    const failed = checks.filter(item => !item.ok);
    report.textContent = JSON.stringify({ checks, failed: failed.length });
    document.body.setAttribute('data-test-status', failed.length ? 'FAIL' : 'PASS');
  } catch (error) {
    checks.push({ name: 'uncaught browser-test error', ok: false, detail: String(error && error.message || error) });
    report.textContent = JSON.stringify({ checks, failed: checks.filter(item => !item.ok).length });
    document.body.setAttribute('data-test-status', 'FAIL');
  }
})();
</script></body></html>
'@
    $directPath = Join-Path $tempRoot 'widget-browser-test.html'

    $externalFixture = @'
<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Cross-origin embed host test</title></head><body>
<div id="embedTarget"></div><pre id="report">RUNNING</pre>
<script>
(function () {
  const target = document.getElementById('embedTarget');
  const report = document.getElementById('report');
  const checks = [];
  const done = () => {
    const failed = checks.filter(item => !item.ok);
    report.textContent = JSON.stringify({ checks, failed: failed.length });
    document.body.setAttribute('data-test-status', failed.length ? 'FAIL' : 'PASS');
  };
  target.addEventListener('load', function (event) {
    if (!event.target || event.target.tagName !== 'IFRAME') return;
    const frame = event.target;
    checks.push({ name: 'third-party iframe load event', ok: true });
    checks.push({ name: 'iframe URL has /widget/ trailing slash', ok: new URL(frame.src).pathname === '/widget/', detail: frame.src });
    checks.push({ name: 'iframe title and fixed starting height', ok: !!frame.title && frame.height === '900' });
    checks.push({ name: 'third-party parent cannot read cross-origin widget document', ok: frame.contentDocument === null });
    done();
  }, true);
  const loader = document.createElement('script');
  loader.src = 'http://127.0.0.1:PORT_TOKEN/widget/embed.v1.js?v=1.1.0';
  loader.setAttribute('data-target', 'embedTarget');
  loader.onerror = function () { checks.push({ name: 'loader script loaded from second origin', ok: false }); done(); };
  document.head.appendChild(loader);
  setTimeout(function () {
    if (!document.body.hasAttribute('data-test-status')) {
      checks.push({ name: 'third-party iframe load completed before timeout', ok: false });
      done();
    }
  }, 10000);
})();
</script></body></html>
'@
    $externalPath = Join-Path $tempRoot 'cross-origin-host-test.html'

    # Reserve an available TCP port, then let the Python server bind all loopback hostnames.
    $listener = [System.Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, 0)
    $listener.Start()
    $port = ([Net.IPEndPoint]$listener.LocalEndpoint).Port
    $listener.Stop()

    $directFixture = $directFixture.Replace('__PORT__', [string]$port)
    $externalFixture = $externalFixture.Replace('PORT_TOKEN', [string]$port)
    [IO.File]::WriteAllText($directPath, $directFixture, [Text.UTF8Encoding]::new($false))
    [IO.File]::WriteAllText($externalPath, $externalFixture, [Text.UTF8Encoding]::new($false))

    if ($pythonMode -eq 'py') {
        $serverArgs = "-3 -m http.server $port --bind 0.0.0.0 --directory `"$tempRoot`""
    } else {
        $serverArgs = "-m http.server $port --bind 0.0.0.0 --directory `"$tempRoot`""
    }
    $server = Start-Process -FilePath $pythonCommand.Source -ArgumentList $serverArgs -PassThru -WindowStyle Hidden
    $ready = $false
    for ($i = 0; $i -lt 40; $i++) {
        Start-Sleep -Milliseconds 250
        try {
            $null = Invoke-WebRequest -Uri "http://127.0.0.1:$port/widget/" -UseBasicParsing -TimeoutSec 2
            $ready = $true
            break
        } catch { }
    }
    if (-not $ready) { throw 'The temporary local HTTP server did not become ready.' }

    Write-Host "Browser: $browserPath"
    Write-Host "Temporary test origin: http://127.0.0.1:$port"
    foreach ($width in @(280, 320, 375, 480, 600, 700)) {
        Invoke-BrowserDump -Url "http://127.0.0.1:$port/widget-browser-test.html" -Width $width -Name "light-$width"
    }
    if (-not $SkipCurrencyNetwork) {
        Invoke-BrowserDump -Url "http://127.0.0.1:$port/widget-browser-test.html?currency=1" -Width 375 -Name 'currency-375' -VirtualBudget 60000
    }
    Invoke-BrowserDump -Url "http://127.0.0.1:$port/widget-browser-test.html" -Width 375 -Name 'dark-375' -Dark
    Invoke-BrowserDump -Url "http://localhost:$port/cross-origin-host-test.html" -Width 800 -Name 'third-party-host' -VirtualBudget 16000

    Write-Host "`n===== PHASE 5 BROWSER RESULTS ====="
    foreach ($result in $results) { Write-Host $result }
    Write-Host 'NOTE: Local browser CORS success is not a substitute for checking the production www origin and deployed iframe response headers.'
    Write-Host 'PASS: Browser smoke tests completed.'
} catch {
    $failed = $true
    Write-Host ('BROWSER TEST ERROR: ' + $_.Exception.Message) -ForegroundColor Red
} finally {
    if ($server -and -not $server.HasExited) {
        Stop-Process -Id $server.Id -Force -ErrorAction SilentlyContinue
    }
    if (Test-Path $tempRoot) { Remove-Item -Path $tempRoot -Recurse -Force -ErrorAction SilentlyContinue }
}
if ($failed) { exit 1 }
