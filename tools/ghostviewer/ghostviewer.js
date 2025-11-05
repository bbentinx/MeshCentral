#!/usr/bin/env node
"use strict";

const minimist = require('minimist');
const WebSocket = require('ws');
const crypto = require('crypto');
const { URL } = require('url');
const fs = require('fs');
const path = require('path');

const args = minimist(process.argv.slice(2), {
    boolean: ['help', 'insecure', 'debug'],
    string: ['url', 'loginuser', 'loginpass', 'token', 'loginkey', 'loginkeyfile', 'logindomain', 'proxy', 'node', 'id', 'retry', 'config', 'nodes', 'logincookie', 'logfile'],
    alias: { node: 'id' }
});

if (args.help) {
    printHelp();
    process.exit(0);
}

const configFile = args.config;
const config = loadConfig(configFile);

const nodeIds = collectNodeIds(args, config);
if (nodeIds.length === 0) {
    console.error('Missing node identifier. Use --node, --nodes or defina "nodes" no arquivo de configuração.');
    printHelp(true);
    process.exit(1);
}

const controlUrl = normalizeControlUrl(firstDefined(args.url, config.url, 'wss://localhost:443/control.ashx'));
const retryDelay = parseInt(firstDefined(args.retry, config.retry), 10);
const logStream = openLogStream(firstDefined(args.logfile, config.logfile));

const baseOptions = {
    controlUrl,
    username: firstDefined(args.loginuser, config.loginuser, 'admin'),
    password: resolvePassword(args, config),
    token: firstDefined(args.token, config.token),
    loginKey: firstDefined(args.loginkey, config.loginkey),
    loginKeyFile: firstDefined(args.loginkeyfile, config.loginkeyfile),
    loginDomain: firstDefined(args.logindomain, config.logindomain),
    loginCookie: firstDefined(args.logincookie, config.logincookie, config.loginCookie),
    proxy: firstDefined(args.proxy, config.proxy),
    insecure: Boolean(args.insecure || config.insecure),
    retryDelay: Number.isFinite(retryDelay) && retryDelay > 0 ? retryDelay : 10000,
    debug: Boolean(args.debug || config.debug),
    logStream
};

if (!baseOptions.password && !baseOptions.loginKey && !baseOptions.loginKeyFile && !baseOptions.loginCookie) {
    console.error('Informe credenciais usando --loginpass, --loginkey/--loginkeyfile, --logincookie ou variáveis de ambiente.');
    process.exit(1);
}

const viewers = nodeIds.map((nodeId) => new GhostViewer(Object.assign({}, baseOptions, { nodeId })));
viewers.forEach((viewer) => viewer.start());

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

function shutdown(signal) {
    console.log(`\nStopping ghost viewer${viewers.length > 1 ? 's' : ''}... (${signal})`);
    let pending = viewers.length;
    if (pending === 0) { process.exit(0); return; }
    viewers.forEach((viewer) => {
        viewer.stop(() => {
            pending--;
            if (pending === 0) {
                if (logStream) {
                    logStream.end(() => process.exit(0));
                } else {
                    process.exit(0);
                }
            }
        });
    });
}

function printHelp(isError) {
    const out = isError ? console.error : console.log;
    out('MeshCentral Ghost Viewer - mantém sessões de área de trabalho abertas para gravação contínua.');
    out('');
    out('Uso: node tools/ghostviewer/ghostviewer.js --url wss://servidor/control.ashx --loginuser admin --loginpass senha --node node/DOMÍNIO/ID');
    out('');
    out('Parâmetros principais:');
    out('  --node, --id            Identificador completo do dispositivo (ex.: node/DOMÍNIO/xxxxxxxx).');
    out('  --nodes                 Lista separada por vírgula ou opção repetida de --node.');
    out('  --config                Caminho de um arquivo JSON com parâmetros e lista de nós.');
    out('  --url                   URL do WebSocket de controle (padrão: wss://localhost:443/control.ashx).');
    out('  --loginuser             Conta de login (padrão: admin).');
    out('  --loginpass             Senha da conta. Pode ser omitido se MC_GHOSTVIEWER_PASSWORD estiver definido.');
    out('  --token                 Código 2FA, quando necessário.');
    out('  --loginkey / --loginkeyfile  Utilizar chave de login no lugar de usuário/senha.');
    out('  --logincookie           Cookie de login já emitido pelo servidor.');
    out('  --logindomain           Domínio usado ao empregar uma chave de login.');
    out('  --proxy                 Proxy HTTP/HTTPS (ex.: http://usuario:senha@proxy:8080).');
    out('  --retry                 Intervalo entre tentativas de reconexão em ms (padrão: 10000).');
    out('  --insecure              Aceitar certificados TLS autoassinados (desativado por padrão).');
    out('  --debug                 Habilitar saída detalhada sobre mensagens de controle e relay.');
    out('  --logfile               Caminho de arquivo para registrar os eventos do Ghost Viewer.');
    out('  --help                  Mostrar esta ajuda.');
}

function openLogStream(filename) {
    if (!filename) return null;
    try {
        const dir = path.dirname(filename);
        if (dir && dir !== '.') { fs.mkdirSync(dir, { recursive: true }); }
        return fs.createWriteStream(filename, { flags: 'a', encoding: 'utf8' });
    } catch (err) {
        console.error('Não foi possível abrir o arquivo de log: ' + err.message);
        process.exit(1);
    }
}

function normalizeControlUrl(input) {
    if (!input) return 'wss://localhost:443/control.ashx';
    if (!/^wss?:\/\//i.test(input)) {
        throw new Error('Invalid --url value. Expect ws:// ou wss://');
    }
    let url = input;
    const idx = url.indexOf('?');
    const base = idx >= 0 ? url.substring(0, idx) : url;
    if (!base.endsWith('.ashx')) {
        url = (base.endsWith('/') ? base : (base + '/')) + 'control.ashx' + (idx >= 0 ? input.substring(idx) : '');
    }
    return url;
}

function loadConfig(filename) {
    if (!filename) return {};
    try {
        const content = fs.readFileSync(filename, 'utf8');
        const data = JSON.parse(content);
        if (!data || typeof data !== 'object') { throw new Error('JSON inválido.'); }
        return data;
    } catch (err) {
        console.error('Não foi possível ler o arquivo de configuração:', err.message);
        process.exit(1);
    }
}

function firstDefined() {
    for (let i = 0; i < arguments.length; i++) {
        const value = arguments[i];
        if (value !== undefined && value !== null) { return value; }
    }
    return undefined;
}

function resolvePassword(args, config) {
    if (args.loginpass != null) { return String(args.loginpass); }
    if (config && typeof config.passwordEnv === 'string') {
        const envValue = process.env[config.passwordEnv];
        if (envValue) { return envValue; }
    }
    if (process.env.MC_GHOSTVIEWER_PASSWORD) { return process.env.MC_GHOSTVIEWER_PASSWORD; }
    if (config) {
        if (config.loginpass != null) { return String(config.loginpass); }
        if (config.password != null) { return String(config.password); }
    }
    return undefined;
}

function collectNodeIds(args, config) {
    const nodes = [];
    nodes.push.apply(nodes, normalizeNodeList(args.node));
    nodes.push.apply(nodes, normalizeNodeList(args.nodes));
    if (config) {
        nodes.push.apply(nodes, normalizeNodeList(config.node));
        nodes.push.apply(nodes, normalizeNodeList(config.nodes));
    }
    const unique = Array.from(new Set(nodes.filter(Boolean)));
    return unique;
}

function normalizeNodeList(value) {
    if (value == null) { return []; }
    if (Array.isArray(value)) {
        return value.map(String).map((v) => v.trim()).filter(Boolean);
    }
    if (typeof value === 'string') {
        return value.split(',').map((v) => v.trim()).filter(Boolean);
    }
    return [];
}

function parseLoginKey(options) {
    if (options.loginCookie) { return { loginCookie: options.loginCookie }; }
    if (!options.loginKey && !options.loginKeyFile) return {};
    const keyData = options.loginKey ? options.loginKey.trim() : loadKeyFile(options.loginKeyFile);
    let loginCookie = null;
    let keyBuffer = null;
    if (/^[0-9a-fA-F]{160}$/.test(keyData)) {
        keyBuffer = Buffer.from(keyData, 'hex');
        if (keyBuffer.length !== 80) { keyBuffer = null; loginCookie = keyData; }
    } else {
        loginCookie = keyData;
    }
    return { loginCookie, keyBuffer };
}

function loadKeyFile(filename) {
    try {
        return fs.readFileSync(filename, 'utf8').replace(/\s+/g, '');
    } catch (err) {
        console.error('Unable to read login key file: ' + err.message);
        process.exit(1);
    }
}

function encodeCookie(o, key) {
    if (!key) return null;
    try {
        o.time = Math.floor(Date.now() / 1000);
        const iv = crypto.randomBytes(12);
        const cipher = crypto.createCipheriv('aes-256-gcm', key.slice(0, 32), iv);
        const crypted = Buffer.concat([cipher.update(JSON.stringify(o), 'utf8'), cipher.final()]);
        return Buffer.concat([iv, cipher.getAuthTag(), crypted]).toString('base64').replace(/\+/g, '@').replace(/\//g, '$');
    } catch (err) {
        return null;
    }
}

class GhostViewer {
    constructor(opts) {
        this.options = opts;
        this.baseControlUrl = opts.controlUrl;
        this.nodeId = opts.nodeId;
        this.retryDelay = opts.retryDelay;
        this.proxy = opts.proxy;
        this.insecure = !!opts.insecure;
        this.debug = !!opts.debug;
        this.cookieTimer = null;
        this.controlWs = null;
        this.relayWs = null;
        this.controlReconnectTimer = null;
        this.relayReconnectTimer = null;
        this.relayHandshakeDone = false;
        this.relayId = null;
        this.authCookie = null;
        this.relayCookie = null;
        this.lastAuthRequest = 0;
        this.controlUrlInfo = new URL(this.baseControlUrl);
        this.domainPath = this.controlUrlInfo.pathname.substring(0, this.controlUrlInfo.pathname.lastIndexOf('/') + 1);
        if (!this.domainPath.endsWith('/')) { this.domainPath += '/'; }
        const loginKeyInfo = parseLoginKey(opts);
        this.loginCookie = loginKeyInfo.loginCookie;
        this.loginKey = loginKeyInfo.keyBuffer;
        this.logStream = opts.logStream || null;
    }

    start() {
        this.log('info', 'Ghost viewer iniciando.');
        this.connectControl();
    }

    stop(callback) {
        clearTimeout(this.controlReconnectTimer);
        clearTimeout(this.relayReconnectTimer);
        clearInterval(this.cookieTimer);
        if (this.controlWs) {
            try { this.controlWs.close(); } catch (err) { }
            this.controlWs = null;
        }
        if (this.relayWs) {
            try { this.relayWs.close(); } catch (err) { }
            this.relayWs = null;
        }
        if (callback) { setTimeout(callback, 100); }
    }

    connectControl() {
        clearTimeout(this.controlReconnectTimer);
        const headers = {};
        const wsOptions = { rejectUnauthorized: !this.insecure, checkServerIdentity: () => null };
        let targetUrl = this.baseControlUrl;
        let urlObj = new URL(this.baseControlUrl);
        if (this.proxy) {
            try {
                const HttpsProxyAgent = require('https-proxy-agent');
                wsOptions.agent = new HttpsProxyAgent(this.proxy);
            } catch (err) {
                console.error('Missing dependency https-proxy-agent. Execute "npm install https-proxy-agent".');
                process.exit(1);
            }
        }

        if (this.loginKey) {
            const domainId = this.options.loginDomain || '';
            const user = this.options.username || 'admin';
            const authCookie = encodeCookie({ userid: `user/${domainId}/${user}`, domainid: domainId }, this.loginKey);
            urlObj = new URL(this.baseControlUrl);
            urlObj.searchParams.set('auth', authCookie);
            targetUrl = urlObj.toString();
        } else if (this.loginCookie) {
            urlObj = new URL(this.baseControlUrl);
            urlObj.searchParams.set('auth', this.loginCookie);
            targetUrl = urlObj.toString();
        } else if (this.options.password != null) {
            const username = this.options.username || 'admin';
            const tokenPart = this.options.token ? ',' + Buffer.from(String(this.options.token), 'binary').toString('base64') : '';
            headers['x-meshauth'] = Buffer.from(String(username), 'binary').toString('base64') + ',' + Buffer.from(String(this.options.password), 'binary').toString('base64') + tokenPart;
            wsOptions.headers = headers;
        }

        this.log('info', `Conectando ao controle: ${targetUrl}`);
        this.debugLog('Opções de conexão (proxy=' + (this.proxy ? 'sim' : 'não') + ', insecure=' + this.insecure + ').');
        this.controlWs = new WebSocket(targetUrl, wsOptions);
        this.controlWs.on('open', () => this.onControlOpen());
        this.controlWs.on('message', (msg) => this.onControlMessage(msg));
        this.controlWs.on('close', (code) => this.onControlClose(code));
        this.controlWs.on('error', (err) => this.onControlError(err));
    }

    onControlOpen() {
        this.log('info', 'Conexão de controle estabelecida.');
        this.requestAuthCookie(true);
    }

    onControlMessage(raw) {
        this.debugLog('Controle <- ' + (typeof raw === 'string' ? raw : '[binário]'));
        let data = null;
        try { data = JSON.parse(raw); } catch (err) { return; }
        if (!data || typeof data.action !== 'string') return;
        if (data.action === 'authcookie') {
            this.authCookie = data.cookie;
            this.relayCookie = data.rcookie;
            if (!this.cookieTimer) {
                this.cookieTimer = setInterval(() => this.requestAuthCookie(false), 30 * 60 * 1000);
            }
            this.debugLog('Cookies de sessão atualizados.');
            this.ensureRelay();
        } else if (data.action === 'userinfo') {
            this.log('info', `Autenticado como ${data.userinfo ? data.userinfo.name : 'desconhecido'}`);
        } else if (data.action === 'ping') {
            this.sendControl({ action: 'pong' });
        } else if (data.action === 'msg' && data.type === 'notify') {
            this.log('notify', `${data.title || ''} ${data.value || ''}`.trim());
        }
    }

    onControlClose(code) {
        this.log('warn', `Controle desconectado (${code || 'sem código'}).`);
        this.scheduleControlReconnect();
        this.dropRelay();
    }

    onControlError(err) {
        this.log('error', `Falha no canal de controle: ${err.message || err}`);
    }

    scheduleControlReconnect() {
        clearTimeout(this.controlReconnectTimer);
        this.controlReconnectTimer = setTimeout(() => {
            this.controlWs = null;
            this.connectControl();
        }, this.retryDelay);
    }

    requestAuthCookie(force) {
        if (!this.controlWs || this.controlWs.readyState !== WebSocket.OPEN) return;
        const now = Date.now();
        if (!force && now - this.lastAuthRequest < 5000) return;
        this.lastAuthRequest = now;
        try { this.controlWs.send(JSON.stringify({ action: 'authcookie' })); } catch (err) { }
        try { this.controlWs.send(JSON.stringify({ action: 'userinfo' })); } catch (err) { }
    }

    ensureRelay() {
        if (!this.controlWs || this.controlWs.readyState !== WebSocket.OPEN) return;
        if (!this.authCookie || !this.relayCookie) {
            this.requestAuthCookie(true);
            return;
        }
        if (this.relayWs && this.relayWs.readyState === WebSocket.OPEN) return;
        if (this.relayWs && this.relayWs.readyState === WebSocket.CONNECTING) return;
        clearTimeout(this.relayReconnectTimer);
        this.openRelay();
    }

    openRelay() {
        this.relayId = crypto.randomBytes(9).toString('hex');
        this.relayHandshakeDone = false;
        const relayUrl = `${this.controlUrlInfo.protocol}//${this.controlUrlInfo.host}${this.domainPath}meshrelay.ashx?browser=1&p=2&nodeid=${this.nodeId}&id=${this.relayId}` + (this.authCookie ? `&auth=${this.authCookie}` : '');
        const wsOptions = { rejectUnauthorized: !this.insecure, checkServerIdentity: () => null };
        if (this.proxy) {
            try {
                const HttpsProxyAgent = require('https-proxy-agent');
                wsOptions.agent = new HttpsProxyAgent(this.proxy);
            } catch (err) {
                console.error('Missing dependency https-proxy-agent. Execute "npm install https-proxy-agent".');
                process.exit(1);
            }
        }
        this.log('info', `Abrindo relay: ${relayUrl}`);
        this.relayWs = new WebSocket(relayUrl, wsOptions);
        this.relayWs.on('open', () => this.onRelayOpen());
        this.relayWs.on('message', (data) => this.onRelayMessage(data));
        this.relayWs.on('close', (code) => this.onRelayClose(code));
        this.relayWs.on('error', (err) => this.onRelayError(err));

        const relayCommand = '*' + this.domainPath + `meshrelay.ashx?p=2&nodeid=${this.nodeId}&id=${this.relayId}&rauth=${this.relayCookie}`;
        this.debugLog('Enviando comando tunnel: ' + relayCommand);
        this.sendControl({ action: 'msg', type: 'tunnel', nodeid: this.nodeId, value: relayCommand, usage: 2 });
    }

    dropRelay() {
        if (this.relayWs) {
            try { this.relayWs.close(); } catch (err) { }
            this.relayWs = null;
        }
        this.relayHandshakeDone = false;
        clearTimeout(this.relayReconnectTimer);
        this.debugLog('Relay descartado.');
    }

    onRelayOpen() {
        this.log('info', 'Aguardando agente conectar...');
    }

    onRelayMessage(data) {
        this.debugLog('Relay <- ' + (typeof data === 'string' ? data : '[binário]'));
        if (typeof data === 'string') {
            if (data === 'c' || data === 'cr') {
                if (!this.relayHandshakeDone) {
                    this.relayHandshakeDone = true;
                    try { this.relayWs.send('2'); } catch (err) { }
                    this.sendCtrlMessage({ type: 'options', viewonly: true });
                    this.log('info', data === 'cr' ? 'Sessão gravada pelo servidor.' : 'Sessão conectada.');
                }
                return;
            }
            let msg = null;
            if (data[0] === '{') {
                try { msg = JSON.parse(data); } catch (err) { }
            }
            if (msg && msg.ctrlChannel === '102938') {
                if (msg.type === 'ping') {
                    this.sendCtrlMessage({ type: 'pong' });
                } else if (msg.type === 'console' && msg.msg) {
                    this.log('console', msg.msg);
                } else {
                    this.debugLog('Controle recebido do agente: ' + JSON.stringify(msg));
                }
            }
        }
    }

    onRelayClose(code) {
        this.log('warn', `Relay encerrado (${code || 'sem código'}).`);
        this.relayWs = null;
        this.relayHandshakeDone = false;
        this.scheduleRelayReconnect();
    }

    onRelayError(err) {
        this.log('error', `Falha no relay: ${err.message || err}`);
    }

    scheduleRelayReconnect() {
        clearTimeout(this.relayReconnectTimer);
        this.relayReconnectTimer = setTimeout(() => this.ensureRelay(), this.retryDelay);
    }

    sendControl(obj) {
        if (!this.controlWs || this.controlWs.readyState !== WebSocket.OPEN) return;
        const payload = JSON.stringify(obj);
        this.debugLog('Controle -> ' + payload);
        try { this.controlWs.send(payload); } catch (err) { }
    }

    sendCtrlMessage(body) {
        if (!this.relayWs || this.relayWs.readyState !== WebSocket.OPEN) return;
        const payload = Object.assign({ ctrlChannel: '102938' }, body);
        const text = JSON.stringify(payload);
        this.debugLog('Relay -> ' + text);
        try { this.relayWs.send(text); } catch (err) { }
    }

    log(level, message) {
        const text = `[${level}] [${this.nodeId}] ${message}`;
        this.writeLog(level, text);
        if (level === 'debug' && !this.debug) { return; }
        if (level === 'error') { console.error(text); }
        else if (level === 'warn') { console.warn(text); }
        else if (level === 'notify') { console.log(text); }
        else if (level === 'console') { console.log(`[console] [${this.nodeId}] ${message}`); }
        else { console.log(text); }
    }

    debugLog(message) {
        this.log('debug', message);
    }

    writeLog(level, text) {
        if (!this.logStream) return;
        const stamp = new Date().toISOString();
        try {
            this.logStream.write(`${stamp} ${text}\n`);
        } catch (err) {
            if (level !== 'error') { console.error(`[error] [${this.nodeId}] Falha ao escrever log: ${err.message}`); }
        }
    }
}

