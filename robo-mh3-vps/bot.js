/* ==========================================================
   ROBÔ MH3 — versão 3, com painel de controle
   ----------------------------------------------------------
   Depois de ligar, abra no navegador:

              http://localhost:3000

   Tudo se configura por lá. Não precisa mais mexer neste
   arquivo nem abrir o Bloco de Notas.
   ========================================================== */

const {
  default: makeWASocket,
  useMultiFileAuthState,
  fetchLatestWaWebVersion,
  DisconnectReason,
  normalizeMessageContent,
  jidNormalizedUser,
  generateMessageIDV2,
  makeCacheableSignalKeyStore,
} = require('@whiskeysockets/baileys')
const qrcode = require('qrcode-terminal')
const QRImagem = require('qrcode')
const fs = require('fs')
const http = require('http')
const path = require('path')
const crypto = require('crypto')

const PORTA = Number(process.env.PORTA) || 3000
// Na VPS o painel continua so local (acesse por tunel SSH). Para expor,
// defina PAINEL_HOST=0.0.0.0 E cadastre uma senha no painel.
const PAINEL_HOST = process.env.PAINEL_HOST || '127.0.0.1'
const ARQ_VERSAO_WA = path.join(__dirname, 'versao-wa.json')
const ARQ_CONFIG = path.join(__dirname, 'config.json')
const ARQ_DADOS = path.join(__dirname, 'dados.json')
const ARQ_PAINEL = path.join(__dirname, 'painel.html')
const PASTA_SESSAO = path.join(__dirname, 'sessao')
const ARQ_ATENDIMENTOS = path.join(__dirname, 'atendimento-humano.json')
const VERSAO_CORRECAO = 'atendimento-10min-horario-com-qr-6'
const TEMPO_INATIVIDADE = 10 * 60 * 1000

const silencioso = {
  level: 'silent',
  fatal() {}, error() {}, warn() {}, info() {}, debug() {}, trace() {},
  child() { return silencioso },
}

/* ==========================================================
   CONFIGURAÇÃO PADRÃO
   Usada só na primeira vez. Depois vale o config.json,
   que o painel escreve.
   ========================================================== */

const CONFIG_PADRAO = {
  empresa: 'MH3',
  abre: 8,
  fecha: 18,
  diasQueAtende: [1, 2, 3, 4, 5],
  horasParaRepetirMenu: 6,
  horasSemRepetirAviso: 2,
  avisarResponsavel: true,
  atendimentoAtivo: true,
  palavrasMenu: ['menu', '0', 'voltar', 'opcoes', 'inicio'],
  senha: '',

  menu: `*MH3* 👋
_Atendimento automático_

{saudacao}! Como podemos te ajudar hoje?
É só digitar o *número* da opção:

*1️⃣ COMERCIAL*
💼 _Orçamentos, preços e pedidos_

*2️⃣ FINANCEIRO*
💳 _Boletos, notas e pagamentos_

*3️⃣ OPERACIONAL*
🔧 _Entregas, prazos e suporte_

*4️⃣ OUTROS ASSUNTOS*
💬 _Fale com nossa equipe_

━━━━━━━━━━━━━
🕗 Seg a Sex · 8h às 18h`,

  ausencia: `🌙 *Estamos fechados agora*

Sua mensagem chegou! ✅
Assim que abrirmos, você é o *primeiro da fila*.

🕗 *Nosso horário*
Segunda a sexta, das 8h às 18h

💬 Se quiser adiantar, já deixe seu *nome* e o que você precisa — assim eu chego resolvendo.

Obrigado pela preferência! 🙏`,

  setores: {
    '1': {
      ativo: true,
      nome: 'COMERCIAL',
      emoji: '💼',
      descricao: 'Orçamentos, preços e pedidos',
      responsavel: 'Noninho',
      numero: '5531999776105',
      mandarContatoParaCliente: false,
      resposta: `✅ *COMERCIAL*

Você vai falar com o *Noninho* 💼

👇 *Clique no link abaixo*
{link}

_A conversa abre direto, sem precisar salvar o contato._

⏱️ Ele já foi avisado que você está chamando. Se não responder de imediato, é porque está em outro atendimento — sua mensagem *não se perde* e ele te retorna assim que puder.

━━━━━━━━━━━━━
↩️ Digite *0* a qualquer momento para voltar ao menu.`,
    },
    '2': {
      ativo: true,
      nome: 'FINANCEIRO',
      emoji: '💳',
      descricao: 'Boletos, notas e pagamentos',
      responsavel: 'Cinthia',
      numero: '5531999776005',
      mandarContatoParaCliente: false,
      resposta: `✅ *FINANCEIRO*

Você vai falar com a *Cinthia* 💳

👇 *Clique no link abaixo*
{link}

_A conversa abre direto, sem precisar salvar o contato._

⏱️ Ela já foi avisada que você está chamando. Se não responder de imediato, é porque está em outro atendimento — sua mensagem *não se perde* e ela te retorna assim que puder.

━━━━━━━━━━━━━
↩️ Digite *0* a qualquer momento para voltar ao menu.`,
    },
    '3': {
      ativo: true,
      nome: 'OPERACIONAL',
      emoji: '🔧',
      descricao: 'Entregas, prazos e suporte',
      responsavel: 'Equipe Operacional',
      numero: '5531995643111',
      mandarContatoParaCliente: false,
      resposta: `✅ *OPERACIONAL*

Você vai falar com nossa *equipe técnica* 🔧

👇 *Clique no link abaixo*
{link}

_A conversa abre direto, sem precisar salvar o contato._

⏱️ A equipe já foi avisada. Se não responderem de imediato, é porque estão em campo — sua mensagem *não se perde* e alguém te retorna assim que puder.

━━━━━━━━━━━━━
↩️ Digite *0* a qualquer momento para voltar ao menu.`,
    },
    '4': {
      ativo: true,
      nome: 'ATENDIMENTO',
      emoji: '💬',
      descricao: 'Fale com nossa equipe',
      responsavel: 'Noninho',
      numero: '5531999776105',
      mandarContatoParaCliente: false,
      resposta: `💬 *ESTAMOS AQUI*

Pode contar com detalhes o que você precisa que eu te ajudo por aqui mesmo.

Se for assunto de outro setor, eu direciono internamente — _sem você precisar repetir tudo de novo_.

⏱️ Se demorarmos um pouco, é atendimento em andamento. Sua mensagem *não se perde*.

━━━━━━━━━━━━━
↩️ Digite *0* a qualquer momento para voltar ao menu.`,
    },
  },
}

/* ========================================================== */

function carregarConfig() {
  if (fs.existsSync(ARQ_CONFIG)) {
    try {
      const lido = JSON.parse(fs.readFileSync(ARQ_CONFIG, 'utf8'))
      return { ...CONFIG_PADRAO, ...lido }
    } catch (e) {
      // NUNCA apagar a configuracao do usuario: guarda uma copia antes
      const copia = ARQ_CONFIG + '.quebrado'
      try { fs.copyFileSync(ARQ_CONFIG, copia) } catch (x) {}
      console.log('[!] config.json ilegivel: ' + e.message)
      console.log('[!] guardei uma copia em config.json.quebrado e segui com o padrao')
      return { ...CONFIG_PADRAO }
    }
  }
  fs.writeFileSync(ARQ_CONFIG, JSON.stringify(CONFIG_PADRAO, null, 2), 'utf8')
  return { ...CONFIG_PADRAO }
}

function carregarDados() {
  try {
    if (fs.existsSync(ARQ_DADOS)) {
      return JSON.parse(fs.readFileSync(ARQ_DADOS, 'utf8'))
    }
  } catch (e) { /* começa do zero */ }
  return { contadores: {}, menus: 0, ausencias: 0, eventos: [] }
}

function salvarDados() {
  try {
    fs.writeFileSync(ARQ_DADOS, JSON.stringify(dados, null, 2), 'utf8')
  } catch (e) { /* sem drama */ }
}

let config = carregarConfig()
let dados = carregarDados()
const estado = { conectado: false, desde: null, ultimoErro: null, qr: null }
const sessoes = new Set()
let sockAtual = null
let renovandoSessao = false


// MH3_REPARO_ASSISTIDO_V1: reparo seguro com diagnostico e reconexao limitada.
let temporizadorReparoMH3 = null
let tentativasReparoMH3 = 0
let reparandoMH3 = false
const LIMITE_RECONEXAO_MH3 = 8
function cancelarTemporizadorMH3() {
  if (temporizadorReparoMH3) clearTimeout(temporizadorReparoMH3)
  temporizadorReparoMH3 = null
}
function iniciarProtegidoMH3() {
  Promise.resolve().then(() => iniciar()).catch((erro) => {
    const detalhe = erro?.message || String(erro)
    console.log('[ERRO] Falha ao iniciar conexao MH3: ' + detalhe)
    estado.ultimoErro = 'Falha ao iniciar conexao: ' + detalhe
    agendarReconexaoMH3('inicio', detalhe)
  })
}
function agendarReconexaoMH3(codigo, detalhe) {
  if (renovandoSessao || reparandoMH3) return
  cancelarTemporizadorMH3()
  // Nunca desiste: uma queda de internet longa (roteador, VPS) antes deixava
  // o robo parado para sempre apos 8 tentativas. Depois do limite, continua
  // tentando a cada 2 minutos.
  const tentativa = ++tentativasReparoMH3
  const espera = codigo === 515 ? 500
    : tentativa > LIMITE_RECONEXAO_MH3 ? 120000
    : Math.min(2000 * (2 ** (tentativa - 1)), 60000)
  estado.ultimoErro = 'Reconectando (tentativa ' + tentativa + ') - codigo ' + codigo + ' - ' + detalhe + '. Nova tentativa em ' + Math.ceil(espera / 1000) + 's.'
  console.log('[..] ' + estado.ultimoErro)
  temporizadorReparoMH3 = setTimeout(() => {
    temporizadorReparoMH3 = null
    if (!estado.conectado && !renovandoSessao && !reparandoMH3) iniciarProtegidoMH3()
  }, espera)
}
function repararConexaoMH3() {
  if (estado.conectado) return { ok: true, mensagem: 'WhatsApp ja esta conectado; nenhuma alteracao realizada.' }
  if (renovandoSessao || reparandoMH3) return { ok: false, erro: 'Aguarde: ja existe reparo ou renovacao em andamento.' }
  reparandoMH3 = true
  cancelarTemporizadorMH3()
  tentativasReparoMH3 = 0
  estado.conectado = false
  estado.qr = null
  estado.ultimoErro = 'Reparo solicitado: reiniciando comunicacao com WhatsApp, sem apagar a sessao.'
  const anterior = sockAtual
  sockAtual = null
  for (const evento of ['connection.update', 'messages.upsert', 'creds.update']) {
    try { anterior?.ev?.removeAllListeners(evento) } catch (e) {}
  }
  try { anterior?.end(new Error('Reparo manual solicitado no painel')) } catch (e) {}
  console.log('[REPARO] Reiniciando socket MH3; sessao preservada.')
  setTimeout(() => {
    reparandoMH3 = false
    iniciarProtegidoMH3()
  }, 900)
  return { ok: true, mensagem: 'Reparo iniciado. Verifique o status no painel. A sessao foi preservada.' }
}
// FIM MH3_REPARO_ASSISTIDO_V1
function nomeBackupSessao() {
  const data = new Date().toISOString().replace(/[:.]/g, '-').replace('T', '_').replace('Z', '')
  let destino = path.join(__dirname, 'sessao-backup-' + data)
  let numero = 2
  while (fs.existsSync(destino)) destino = path.join(__dirname, 'sessao-backup-' + data + '-' + numero++)
  return destino
}

async function gerarNovaSessao() {
  cancelarTemporizadorMH3()
  tentativasReparoMH3 = 0
  if (renovandoSessao) return
  renovandoSessao = true
  estado.conectado = false
  estado.qr = null
  estado.ultimoErro = 'Preparando um novo QR Code...'

  const anterior = sockAtual
  sockAtual = null
  try { anterior?.end(new Error('Nova conexao solicitada pelo painel')) } catch (e) {}
  for (const evento of ['connection.update', 'messages.upsert', 'creds.update']) {
    try { anterior?.ev?.removeAllListeners(evento) } catch (e) {}
  }

  await new Promise(resolve => setTimeout(resolve, 800))
  try {
    if (fs.existsSync(PASTA_SESSAO)) fs.renameSync(PASTA_SESSAO, nomeBackupSessao())
    estado.ultimoErro = null
    console.log('[painel] sessao anterior guardada; gerando novo QR Code')
  } catch (e) {
    estado.ultimoErro = 'Nao foi possivel guardar a sessao anterior: ' + e.message
    console.log('[ERRO] ' + estado.ultimoErro)
    renovandoSessao = false
    return
  }
  renovandoSessao = false
  // Se falhar (ex.: sem internet), entra no ciclo normal de reconexao.
  iniciarProtegidoMH3()
}


// Sem senha cadastrada, o painel abre direto.
function autorizado(req) {
  if (!config.senha) return true
  const t = req.headers['x-token']
  return !!t && sessoes.has(t)
}

function registrar(tipo, quem, detalhe) {
  dados.eventos.unshift({
    quando: new Date().toISOString(),
    tipo, quem: quem || '', detalhe: detalhe || '',
  })
  if (dados.eventos.length > 100) dados.eventos.length = 100
  salvarDados()
}

/* ==========================================================
   PAINEL — servidor local
   ========================================================== */

function responderJson(res, obj, codigo = 200) {
  const corpo = JSON.stringify(obj)
  res.writeHead(codigo, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  })
  res.end(corpo)
}

const servidorPainel = http.createServer((req, res) => {
  const url = (req.url || '/').split('?')[0]

  if (url === '/' || url === '/index.html' || url === '/painel.html') {
    try {
      const html = fs.readFileSync(ARQ_PAINEL, 'utf8')
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
      return res.end(html)
    } catch (e) {
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' })
      return res.end('Falta o arquivo painel.html na pasta do robo.')
    }
  }

  if (url === '/api/entrar' && req.method === 'POST') {
    let corpo = ''
    req.on('data', (p) => { corpo += p; if (corpo.length > 1e5) req.destroy() })
    req.on('end', () => {
      try {
        const { senha } = JSON.parse(corpo)
        if (!config.senha || senha === config.senha) {
          const token = crypto.randomBytes(24).toString('hex')
          sessoes.add(token)
          if (sessoes.size > 20) sessoes.delete(sessoes.values().next().value)
          return responderJson(res, { ok: true, token })
        }
        responderJson(res, { ok: false, erro: 'Senha incorreta' }, 401)
      } catch (e) {
        responderJson(res, { ok: false, erro: 'pedido invalido' }, 400)
      }
    })
    return
  }

  if (url.startsWith('/api/') && !autorizado(req)) {
    return responderJson(res, { ok: false, precisaSenha: true }, 401)
  }

  if (url === '/api/dados' && req.method === 'GET') {
    return responderJson(res, { estado, config, dados })
  }

  if (url === '/api/config' && req.method === 'POST') {
    let corpo = ''
    req.on('data', (p) => { corpo += p; if (corpo.length > 2e6) req.destroy() })
    req.on('end', () => {
      try {
        const novo = JSON.parse(corpo)
        config = { ...config, ...novo }
        try { if (fs.existsSync(ARQ_CONFIG)) fs.copyFileSync(ARQ_CONFIG, ARQ_CONFIG + '.anterior') } catch (x) {}
        fs.writeFileSync(ARQ_CONFIG, JSON.stringify(config, null, 2), 'utf8')
        console.log('[painel] configuracao salva (copia anterior em config.json.anterior)')
        responderJson(res, { ok: true })
      } catch (e) {
        responderJson(res, { ok: false, erro: e.message }, 400)
      }
    })
    return
  }

  if (url === '/api/alternar' && req.method === 'POST') {
    config.atendimentoAtivo = !config.atendimentoAtivo
    try { fs.writeFileSync(ARQ_CONFIG, JSON.stringify(config, null, 2), 'utf8') } catch (e) {}
    console.log('[painel] atendimento ' + (config.atendimentoAtivo ? 'LIGADO' : 'PAUSADO'))
    return responderJson(res, { ok: true, atendimentoAtivo: config.atendimentoAtivo })
  }

  if (url === '/api/reparar-conexao' && req.method === 'POST') {
    const resultado = repararConexaoMH3()
    return responderJson(res, resultado, resultado.ok ? 200 : 409)
  }

  if (url === '/api/nova-sessao' && req.method === 'POST') {
    if (renovandoSessao) return responderJson(res, { ok: false, erro: 'A renovacao ja esta em andamento.' }, 409)
    responderJson(res, { ok: true, mensagem: 'Preparando novo QR Code' })
    void gerarNovaSessao()
    return
  }

  if (url === '/api/zerar' && req.method === 'POST') {
    dados = { contadores: {}, menus: 0, ausencias: 0, eventos: [] }
    salvarDados()
    return responderJson(res, { ok: true })
  }

  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
  res.end('nao encontrado')
})
servidorPainel.on('error', (e) => {
  if (e.code === 'EADDRINUSE') {
    // Porta ocupada quase sempre = outro robo MH3 ja rodando. Dois robos na
    // mesma sessao derrubam um ao outro (codigo 440) sem parar.
    console.log(`[ERRO] Porta ${PORTA} ocupada: ja existe outro robo MH3 aberto. Encerrando este.`)
    process.exit(1)
  }
  console.log('[ERRO] Painel: ' + e.message)
})
servidorPainel.listen(PORTA, PAINEL_HOST, () => {
  console.log(`\n[painel] Abra no navegador:  http://localhost:${PORTA}\n`)
  iniciarProtegidoMH3()
})

// Um erro solto do Baileys (timer, websocket) derrubava o processo inteiro.
process.on('unhandledRejection', (erro) => {
  console.log('[!] erro nao tratado (ignorado): ' + (erro?.message || String(erro)))
})
process.on('uncaughtException', (erro) => {
  console.log('[!] excecao nao tratada (ignorada): ' + (erro?.stack || String(erro)))
})

/* ==========================================================
   O ROBÔ
   ========================================================== */

const ultimoAviso = new Map()
const mensagensEnviadas = new Map()
let tentativas405 = 0
const mensagensProcessadas = new Set()
let filaMensagens = Promise.resolve()

// Fica separado das configuracoes, dos contadores e da sessao do WhatsApp.
// Se este arquivo estiver ilegivel, nao o sobrescrevemos nem respondemos
// automaticamente, para nao interromper atendimentos humanos existentes.
function carregarAtendimentos() {
  if (!fs.existsSync(ARQ_ATENDIMENTOS)) return { conversas: {}, automaticas: [] }
  const lido = JSON.parse(fs.readFileSync(ARQ_ATENDIMENTOS, 'utf8'))
  if (!lido || !lido.conversas || typeof lido.conversas !== 'object'
    || Array.isArray(lido.conversas) || !Array.isArray(lido.automaticas)) {
    throw new Error('Arquivo de atendimento humano invalido; original preservado.')
  }
  return lido
}

let atendimentos
let erroAtendimentos = null
try { atendimentos = carregarAtendimentos() } catch (e) {
  erroAtendimentos = e
  estado.ultimoErro = 'Nao foi possivel ler atendimento-humano.json. Atendimento automatico suspenso.'
  console.log('[!] ' + estado.ultimoErro)
}
const mensagensAutomaticas = new Set(atendimentos?.automaticas || [])

function salvarAtendimentos() {
  if (erroAtendimentos) throw erroAtendimentos
  atendimentos.automaticas = [...mensagensAutomaticas]
  const temporario = ARQ_ATENDIMENTOS + '.tmp'
  fs.writeFileSync(temporario, JSON.stringify(atendimentos, null, 2), 'utf8')
  fs.renameSync(temporario, ARQ_ATENDIMENTOS)
}

function guardarId(conjunto, id, limite = 5000) {
  conjunto.add(id)
  if (conjunto.size > limite) conjunto.delete(conjunto.values().next().value)
}

function normalizarJid(jid) {
  return jid ? jidNormalizedUser(String(jid)) : ''
}

function conversaDireta(jid) {
  return /@(s\.whatsapp\.net|lid)$/.test(jid || '')
}

// O mesmo contato pode chegar com um identificador LID ou com o telefone.
// Registramos os dois para a pausa continuar valendo entre os aparelhos.
async function identificarConversa(sock, msg) {
  const ids = new Set([msg.key.remoteJid, msg.key.remoteJidAlt]
    .map(normalizarJid).filter(conversaDireta))
  for (const id of [...ids]) {
    if (id.endsWith('@lid')) {
      try {
        const pn = normalizarJid(await sock.signalRepository?.lidMapping?.getPNForLID?.(id))
        if (conversaDireta(pn)) ids.add(pn)
      } catch (e) { /* continua com os identificadores recebidos */ }
    }
  }
  for (const id of ids) {
    for (const alias of (atendimentos.conversas[id]?.ids || [])) ids.add(alias)
  }
  const registros = [...ids].map(id => atendimentos.conversas[id]).filter(Boolean)
  const conversa = registros.sort((a, b) =>
    Math.max(b.alteradoEm || 0, b.ultimaInteracao || 0)
    - Math.max(a.alteradoEm || 0, a.ultimaInteracao || 0))[0]
    || { humano: false, alteradoEm: 0 }
  const mudou = [...ids].some(id => !conversa.ids?.includes(id))
  conversa.ids = [...ids]
  for (const id of ids) atendimentos.conversas[id] = conversa
  if (mudou && conversa.humano) salvarAtendimentos()
  return conversa
}

function mudarAtendimento(conversa, humano) {
  conversa.humano = humano
  conversa.alteradoEm = Date.now()
  conversa.diaAtendimento = null // Campo antigo: o prazo agora e por inatividade.
  if (humano) conversa.ultimaInteracao = conversa.alteradoEm
  if (humano) conversa.menuPendente = false
  salvarAtendimentos()
}

// Cliente e atendente renovam este prazo ao enviar uma mensagem real.
// Mensagens automaticas, historico e eventos duplicados nao renovam o prazo.
function encerrarAtendimentoInativo(conversa, agora) {
  const ultimo = Number(conversa.ultimaInteracao || conversa.alteradoEm || 0)
  const expirou = !Number.isFinite(ultimo) || !ultimo || agora - ultimo >= TEMPO_INATIVIDADE
  if (!expirou || (!conversa.humano && !ultimo)) return
  conversa.humano = false
  conversa.diaAtendimento = null
  conversa.alteradoEm = agora
  conversa.menuPendente = true
  salvarAtendimentos()
}

function identidadesDoRobo(sock) {
  return [sock.user?.id, sock.user?.lid].map(normalizarJid).filter(Boolean)
}

function numeroDoRobo(sock, numero) {
  const numeroLimpo = String(numero || '').replace(/\D/g, '')
  return numeroLimpo && identidadesDoRobo(sock)
    .some(jid => jid.endsWith('@s.whatsapp.net') && jid.split('@')[0] === numeroLimpo)
}

function conteudoDeConversa(msg) {
  const m = normalizeMessageContent(msg.message)
  if (!m || m.protocolMessage || m.reactionMessage) return false
  return ['conversation', 'extendedTextMessage', 'imageMessage', 'videoMessage',
    'audioMessage', 'documentMessage', 'stickerMessage', 'contactMessage',
    'contactsArrayMessage', 'locationMessage', 'liveLocationMessage',
    'buttonsResponseMessage', 'listResponseMessage', 'interactiveResponseMessage']
    .some(tipo => m[tipo] != null)
}

function estaNoHorario() {
  const partes = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Sao_Paulo', weekday: 'short', hour: '2-digit', hourCycle: 'h23'
  }).formatToParts(new Date())
  const dia = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
    .indexOf(partes.find(p => p.type === 'weekday').value)
  if (!config.diasQueAtende.includes(dia)) return false
  const hora = Number(partes.find(p => p.type === 'hour').value)
  return hora >= config.abre && hora < config.fecha
}

function saudacaoDoDia() {
  const h = new Date().getHours()
  if (h >= 5 && h < 12) return 'Bom dia'
  if (h >= 12 && h < 18) return 'Boa tarde'
  return 'Boa noite'
}

// Troca as etiquetas {saudacao}, {nome} e {empresa} pelo valor da hora
function preencherTexto(texto, ctx) {
  ctx = ctx || {}
  let t = String(texto || '')
  t = t.split('{saudacao}').join(saudacaoDoDia())
  t = t.split('{empresa}').join(config.empresa || '')
  const primeiroNome = (ctx.nome || '').trim().split(/\s+/)[0] || ''
  t = t.split('{nome}').join(primeiroNome)
  // se o nome veio vazio, limpa a virgula e o espaco que sobraram
  return t
    .replace(/([,!?])\s*([,!?])/g, '$2')
    .replace(/\s+,/g, ',')
    .replace(/,\s*([!?.])/g, '$1')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
}

// Numero da opcao no inicio da linha do menu: "*1️⃣ COMERCIAL*", "🔟 ...", "1 - ...", "1) ...", "1. ..."
function numeroDaOpcao(linha) {
  const t = String(linha).replace(/^[\s*_~]+/, '')
  if (t.startsWith('🔟')) return '10'
  const m = t.match(/^(\d{1,2})(?:️?⃣|\s*[.)\-–:]\s)/)
  return m ? m[1] : null
}

// Tira do menu as opcoes desativadas ou removidas no painel, junto com a
// linha de descricao que vem logo abaixo, ate a proxima linha em branco.
function menuComSetoresAtivos(texto) {
  const setores = config.setores || {}
  const ativa = (k) => setores[k] && setores[k].ativo !== false
  const saida = []
  let pulando = false
  for (const linha of String(texto || '').split('\n')) {
    const k = numeroDaOpcao(linha)
    if (k) pulando = !ativa(k)
    else if (!linha.trim()) pulando = false
    if (!pulando) saida.push(linha)
  }
  return saida.join('\n').replace(/\n{3,}/g, '\n\n')
}

function semAcento(t) {
  return String(t).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim()
}

function pediuMenu(texto) {
  const lista = config.palavrasMenu || []
  if (!lista.length) return false
  const t = semAcento(texto).replace(/[^a-z0-9\s]/g, '').trim()
  if (!t || t.length > 20) return false
  return lista.some((p) => t === semAcento(p))
}

function ehSaudacao(texto) {
  const t = semAcento(texto).replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim()
  return /^(oi+|ola+|bom dia|boa tarde|boa noite)(?: tudo bem)?$/.test(t)
}

function pegarTexto(msg) {
  const m = normalizeMessageContent(msg.message)
  if (!m) return ''
  return (
    m.conversation ||
    m.extendedTextMessage?.text ||
    m.imageMessage?.caption ||
    m.videoMessage?.caption ||
    m.documentMessage?.caption ||
    m.buttonsResponseMessage?.selectedDisplayText ||
    m.listResponseMessage?.title ||
    ''
  ).trim()
}

async function telefoneDoCliente(sock, msg) {
  const jid = msg.key.remoteJid || ''
  const limpar = (v) => String(v).split('@')[0].split(':')[0]
  if (jid.endsWith('@s.whatsapp.net')) return limpar(jid)
  const alt = msg.key.remoteJidAlt || msg.key.participantAlt
  if (alt && String(alt).includes('@s.whatsapp.net')) return limpar(alt)
  try {
    const pn = await sock.signalRepository?.lidMapping?.getPNForLID?.(jid)
    if (pn) return limpar(pn)
  } catch (e) { /* segue sem o numero */ }
  return null
}

function formatarBonito(telefone) {
  if (!telefone) return null
  const n = telefone.replace(/\D/g, '').replace(/^55/, '')
  if (n.length === 11) return `(${n.slice(0, 2)}) ${n.slice(2, 7)}-${n.slice(7)}`
  if (n.length === 10) return `(${n.slice(0, 2)}) ${n.slice(2, 6)}-${n.slice(6)}`
  return telefone
}

// MH3_FIX_405_WA_WEB_V2: usa a revisao real do WhatsApp Web para evitar o 405.
// Nao altera nem apaga a sessao, config, dados ou atendimentos.
// O Baileys pode conter uma revisao padrao obsoleta. A consulta nunca usa
// silenciosamente essa revisao em caso de falha.
async function consultarVersaoWhatsAppWebMH3() {
  // Guarda a ultima revisao valida: se o site do WhatsApp Web nao responder
  // (internet instavel), usa a ultima revisao REAL consultada, nao a padrao.
  try {
    const versao = await consultarVersaoOnlineMH3()
    try { fs.writeFileSync(ARQ_VERSAO_WA, JSON.stringify(versao), 'utf8') } catch (e) {}
    return versao
  } catch (erro) {
    try {
      const salva = JSON.parse(fs.readFileSync(ARQ_VERSAO_WA, 'utf8'))
      if (Array.isArray(salva) && salva.length === 3 && salva.every(n => Number.isSafeInteger(n) && n > 0)) {
        console.log('[WA WEB] Consulta falhou (' + (erro?.message || erro) + '); usando ultima revisao salva ' + salva.join('.'))
        return salva
      }
    } catch (e) { /* sem revisao salva */ }
    throw erro
  }
}

async function consultarVersaoOnlineMH3() {
  // Primeiro: metodo fornecido pelo proprio Baileys (quando disponivel).
  if (typeof fetchLatestWaWebVersion === 'function') {
    try {
      const resultado = await fetchLatestWaWebVersion({ signal: AbortSignal.timeout(12000) })
      const versao = resultado?.version
      if (resultado?.isLatest === true && Array.isArray(versao) && versao.length === 3
          && versao.every(n => Number.isSafeInteger(n) && n > 0)) {
        console.log('[WA WEB] Revisao atual consultada: ' + versao.join('.') + ' (Baileys/WhatsApp Web)')
        return versao
      }
      console.log('[WA WEB] Baileys nao conseguiu consultar revisao atual; consultando diretamente.')
    } catch (erro) {
      console.log('[WA WEB] Consulta Baileys falhou: ' + (erro?.message || String(erro)))
    }
  }

  // Compatibilidade com Baileys mais antigo: consulta direto o service worker
  // oficial, sem exigir alteracao no node_modules nem instalar dependencias.
  const resposta = await fetch('https://web.whatsapp.com/sw.js', {
    method: 'GET',
    cache: 'no-store',
    signal: AbortSignal.timeout(12000),
    headers: {
      'sec-fetch-site': 'none',
      'user-agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      'cache-control': 'no-cache',
    },
  })
  if (!resposta.ok) throw new Error('WhatsApp Web nao respondeu: HTTP ' + resposta.status)
  const conteudo = await resposta.text()
  const encontrado = conteudo.match(/\\?"client_revision\\?":\s*(\d+)/)
  if (!encontrado) throw new Error('Nao foi encontrada a revisao no WhatsApp Web (sw.js).')
  const revisao = Number(encontrado[1])
  if (!Number.isSafeInteger(revisao) || revisao < 100000) {
    throw new Error('Revisao invalida recebida do WhatsApp Web.')
  }
  const versao = [2, 3000, revisao]
  console.log('[WA WEB] Revisao atual consultada: ' + versao.join('.') + ' (site oficial)')
  return versao
}

async function iniciar() {
  const versaoWeb = await consultarVersaoWhatsAppWebMH3()
  const { state, saveCreds } = await useMultiFileAuthState(PASTA_SESSAO)

  // Se ainda houver um socket anterior (reconexao), encerra-o antes de abrir
  // outro: dois sockets na mesma sessao derrubam um ao outro (428/440/500).
  const anterior = sockAtual
  if (anterior) {
    for (const evento of ['connection.update', 'messages.upsert']) {
      try { anterior.ev?.removeAllListeners(evento) } catch (e) {}
    }
    try { anterior.end(undefined) } catch (e) {}
  }

  const sock = makeWASocket({
    auth: {
      creds: state.creds,
      // Cache das chaves: menos leitura de disco e menos falhas de criptografia.
      keys: makeCacheableSignalKeyStore(state.keys, silencioso),
    },
    version: versaoWeb,
    logger: silencioso,
    browser: ['Robo MH3', 'Chrome', '3.0'],
    emitOwnEvents: false,
    markOnlineOnConnect: false,
    syncFullHistory: false,
    connectTimeoutMs: 60000,
    defaultQueryTimeoutMs: 60000,
    keepAliveIntervalMs: 25000,
    retryRequestDelayMs: 500,
    // Permite reenviar uma mensagem que o celular do cliente nao conseguiu
    // descriptografar (sem isso aparece "Aguardando mensagem" pro cliente).
    getMessage: async (key) => mensagensEnviadas.get(key.id),
  })
  sockAtual = sock

  async function enviarAutomatico(de, conteudo) {
    if (sock !== sockAtual) return
    // Registra ANTES do envio: ate um eco imediato nao sera confundido
    // com uma mensagem digitada pelo atendente no celular.
    const messageId = generateMessageIDV2(sock.user?.id)
    guardarId(mensagensAutomaticas, messageId)
    salvarAtendimentos()
    const enviada = await sock.sendMessage(de, conteudo, { messageId })
    if (enviada?.message) {
      mensagensEnviadas.set(messageId, enviada.message)
      if (mensagensEnviadas.size > 500) mensagensEnviadas.delete(mensagensEnviadas.keys().next().value)
    }
    return enviada
  }

  sock.ev.on('creds.update', saveCreds)

  sock.ev.on('connection.update', (update) => {
    if (sock !== sockAtual) return
    const { connection, lastDisconnect, qr } = update

    if (qr) {
      console.log('\n[QR] Escaneie pelo painel:  http://localhost:' + PORTA)
      console.log('     Ou pelo codigo abaixo:\n')
      qrcode.generate(qr, { small: true })
      QRImagem.toDataURL(qr, { margin: 1, width: 320 })
        .then((img) => { if (sock === sockAtual) estado.qr = img })
        .catch(() => { if (sock === sockAtual) estado.qr = null })
    }

    if (connection === 'open') {
      cancelarTemporizadorMH3()
      tentativasReparoMH3 = 0
      tentativas405 = 0
      estado.conectado = true
      estado.desde = new Date().toISOString()
      estado.ultimoErro = erroAtendimentos
        ? 'Nao foi possivel ler atendimento-humano.json. Atendimento automatico suspenso.' : null
      estado.qr = null
      console.log('\n[OK] ROBO MH3 v3 CONECTADO')
      console.log('     Correcao: ' + VERSAO_CORRECAO)
      console.log(`     Painel: http://localhost:${PORTA}\n`)
    }

    if (connection === 'close') {
      estado.conectado = false
      const erro = lastDisconnect?.error
      const motivo = erro?.output?.statusCode ?? erro?.statusCode ?? 'desconhecido'
      const detalhe = erro?.message || 'sem detalhe'
      console.log('[CONEXAO MH3] Fechou. Codigo: ' + motivo + ' | Motivo: ' + detalhe)
      if (motivo === DisconnectReason.loggedOut || motivo === 401) {
        cancelarTemporizadorMH3()
        estado.ultimoErro = 'Sessao desvinculada (401). Use Gerar novo QR Code; o reparo simples nao consegue reautorizar o WhatsApp.'
        console.log('[ATENCAO] ' + estado.ultimoErro)
      } else if (motivo === DisconnectReason.connectionReplaced) {
        // 440: outro robo/aparelho abriu a mesma sessao. Reconectar aqui
        // criaria uma briga infinita entre os dois.
        cancelarTemporizadorMH3()
        estado.ultimoErro = 'Conexao substituida (440): existe outro robo MH3 usando esta sessao (outro PC ou a VPS). Feche o outro e clique em Reparar conexao.'
        console.log('[ATENCAO] ' + estado.ultimoErro)
      } else if (motivo === DisconnectReason.forbidden) {
        cancelarTemporizadorMH3()
        estado.ultimoErro = 'WhatsApp bloqueou o acesso deste numero (403). Verifique o numero no celular.'
        console.log('[ATENCAO] ' + estado.ultimoErro)
      } else if (motivo === 405 && ++tentativas405 > 3) {
        cancelarTemporizadorMH3()
        estado.ultimoErro = 'WhatsApp recusou conexao (405) 3 vezes, mesmo com revisao ' + versaoWeb.join('.') + '. Clique em Reparar conexao. Se persistir, atualize o Baileys com backup.'
        console.log('[ATENCAO] ' + estado.ultimoErro)
      } else {
        // 405 ate 3 vezes: reconecta consultando a revisao de novo.
        agendarReconexaoMH3(motivo, detalhe)
      }
    }
  })

  async function avisarResponsavel(setor, cliente) {
    if (!config.avisarResponsavel) return
    if (!setor.numero) return
    if (numeroDoRobo(sock, setor.numero)) return

    const chave = `${cliente.telefone || cliente.nome}-${setor.nome}`
    const agora = Date.now()
    const horas = (agora - (ultimoAviso.get(chave) || 0)) / 3600000
    if (horas < config.horasSemRepetirAviso) {
      console.log('   [..] responsavel ja avisado ha pouco')
      return
    }
    ultimoAviso.set(chave, agora)

    const linhas = [
      `🔔 NOVO ATENDIMENTO — ${setor.nome}`,
      '',
      `Cliente: ${cliente.nome || 'sem nome'}`,
    ]
    if (cliente.telefone) {
      linhas.push(`Telefone: ${formatarBonito(cliente.telefone)}`)
      linhas.push('')
      linhas.push(`Chamar agora: https://wa.me/${cliente.telefone}`)
    } else {
      linhas.push('')
      linhas.push('Numero nao identificado — abra a conversa pelo WhatsApp da ' + config.empresa + '.')
    }

    try {
      await enviarAutomatico(`${setor.numero}@s.whatsapp.net`, { text: linhas.join('\n') })
      console.log(`   [->] avisou ${setor.responsavel}`)
      registrar('aviso', setor.responsavel, setor.nome)
    } catch (e) {
      console.log(`   [!] falhou avisar ${setor.responsavel}: ${e.message}`)
    }
  }

  async function tratarMensagem(msg) {
      if (sock !== sockAtual || erroAtendimentos) return
      const de = normalizarJid(msg.key?.remoteJid)
      if (!conversaDireta(de) || !msg.key?.id || !conteudoDeConversa(msg)) return
      if (mensagensAutomaticas.has(msg.key.id)) return
      const identidades = identidadesDoRobo(sock)
      if ([de, normalizarJid(msg.key.remoteJidAlt)].some(id => identidades.includes(id))) return

      const conversa = await identificarConversa(sock, msg)
      const idEvento = (msg.key.fromMe ? 'saida:' : 'entrada:') + msg.key.id
      if (mensagensProcessadas.has(idEvento)) return
      guardarId(mensagensProcessadas, idEvento)
      const agora = Date.now()
      const ultimo = Number(conversa.ultimaInteracao || conversa.alteradoEm || 0)
      encerrarAtendimentoInativo(conversa, agora)
      conversa.ultimaInteracao = agora
      salvarAtendimentos()

      // Mensagens enviadas pelo aparelho nunca disparam respostas e nao
      // transformam os setores automaticos em atendimento humano.
      if (msg.key.fromMe) {
        return
      }

      const texto = pegarTexto(msg)
      const nome = msg.pushName || ''
      // A opcao 4 tem prioridade sobre saudacoes durante a conversa ativa.
      // Somente menu/0 pedidos explicitamente encerram essa pausa antes
      // dos dez minutos de inatividade. Nos demais setores, saudacoes abrem o menu.
      const voltarAoMenu = conversa.humano
        ? /^(menu|0)$/.test(semAcento(texto))
        : ehSaudacao(texto) || pediuMenu(texto)
      const horarioAberto = estaNoHorario()
      if (horarioAberto && conversa.humano && !voltarAoMenu) return

        if (config.atendimentoAtivo === false) {
          console.log('   [--] atendimento pausado no painel')
          return
        }

        console.log(`[msg] ${nome || de.split('@')[0]}: ${texto.slice(0, 40) || '(sem texto)'}`)
        try { await sock.readMessages([msg.key]) } catch (e) {
          console.log('   [!] nao foi possivel marcar como lida; continuando atendimento')
        }

        if (!horarioAberto) {
          // menu/0 encerram o humano, mas nao sobrepoem o horario fechado.
          if (conversa.humano) mudarAtendimento(conversa, false)
          conversa.menuPendente = true
          salvarAtendimentos()
          // Nao repete o aviso a cada mensagem da mesma conversa.
          if (conversa.ultimaAusencia && agora - conversa.ultimaAusencia < TEMPO_INATIVIDADE) return
          await enviarAutomatico(de, { text: preencherTexto(config.ausencia, { nome }) })
          conversa.ultimaAusencia = agora
          salvarAtendimentos()
          dados.ausencias = (dados.ausencias || 0) + 1
          registrar('ausencia', nome, '')
          console.log('   [->] aviso de ausencia')
          return
        }

        // Cliente pediu o menu de volta ("menu", "0", "voltar"...)
        if (voltarAoMenu || conversa.menuPendente) {
          if (conversa.humano) mudarAtendimento(conversa, false)
          await enviarAutomatico(de, { text: preencherTexto(menuComSetoresAtivos(config.menu), { nome }) })
          conversa.menuPendente = false
          salvarAtendimentos()
          dados.menus = (dados.menus || 0) + 1
          registrar('menu', nome, 'pediu de volta')
          console.log('   [->] reenviou o menu a pedido')
          return
        }

        const opcao = texto.replace(/\D/g, '')
        const achado = texto && texto.length <= 3 ? config.setores[opcao] : null
        const setor = !conversa.menuPendente && achado && achado.ativo !== false ? achado : null

        if (setor) {
          const atendimentoLocal = opcao === '4'
          if (atendimentoLocal) mudarAtendimento(conversa, true)
          const telefone = await telefoneDoCliente(sock, msg)
          // {link} no texto vira o endereco do WhatsApp do responsavel
          let resposta = setor.resposta || ''
          const linkDireto = !atendimentoLocal && setor.numero && !numeroDoRobo(sock, setor.numero)
            ? `https://wa.me/${setor.numero}` : ''
          if (resposta.includes('{link}')) {
            resposta = linkDireto
              ? resposta.split('{link}').join(linkDireto)
              : resposta.split('\n').filter((l) => !l.includes('{link}')).join('\n')
                  .replace(/\n{3,}/g, '\n\n').trim()
          } else if (setor.mandarContatoParaCliente && linkDireto) {
            resposta += `\n\n👉 Toque no link abaixo e fale direto com ${setor.responsavel}:\n${linkDireto}`
          }
          if (atendimentoLocal) {
            resposta = resposta.replace(/https?:\/\/wa\.me\/\S+/gi, '').trim()
            if (!resposta) resposta = 'Voce sera atendido por aqui, neste mesmo numero.'
            if (!/\b(menu|0)\b/i.test(resposta)) resposta += '\n\nPara voltar ao atendimento automatico, digite *menu* ou *0*.'
          }
          await enviarAutomatico(de, { text: preencherTexto(resposta, { nome }) })
          dados.contadores[opcao] = (dados.contadores[opcao] || 0) + 1
          registrar('setor', nome || formatarBonito(telefone) || '', setor.nome)
          console.log(`   [->] opcao ${opcao} (${setor.nome})`)
          if (!atendimentoLocal) await avisarResponsavel(setor, { nome, telefone })
          return
        }

        if (!ultimo || agora - ultimo >= TEMPO_INATIVIDADE) {
          await enviarAutomatico(de, { text: preencherTexto(menuComSetoresAtivos(config.menu), { nome }) })
          dados.menus = (dados.menus || 0) + 1
          registrar('menu', nome, '')
          console.log('   [->] enviou o menu')
          return
        }

        console.log('   [--] conversa em andamento, nao interferiu')
  }

  sock.ev.on('messages.upsert', ({ messages, type }) => {
    if (type !== 'notify' || sock !== sockAtual) return
    // Serializa os eventos: mensagens rapidas depois do "4" esperam a pausa
    // ser gravada. Os eventos de historico/append nao disparam atendimento.
    for (const msg of messages || []) {
      filaMensagens = filaMensagens.then(() => tratarMensagem(msg)).catch(erro => {
        console.log('   [!] erro no atendimento:', erro.message)
      })
    }
    return filaMensagens
  })
}
// iniciarProtegidoMH3() e chamado quando o painel abre a porta (acima).
