import { Chess } from "https://esm.sh/chess.js@1.4.0";

const glyphs = {
  wk:"♔", wq:"♕", wr:"♖", wb:"♗", wn:"♘", wp:"♙",
  bk:"♚", bq:"♛", br:"♜", bb:"♝", bn:"♞", bp:"♟"
};
const pieceTypes = {p:1,n:2,b:3,r:4,q:5,k:6};
const promotionCodes = {q:1,r:2,b:3,n:4};

const boardEl = document.getElementById("board");
const statusEl = document.getElementById("status");
const engineStateEl = document.getElementById("engine-state");
const loadUrlButton = document.getElementById("load-url");
const fileInput = document.getElementById("model-file");
const newGameButton = document.getElementById("new-game");
const watchButton = document.getElementById("watch-toggle");
const ort = window.ort;

let game = new Chess();
let selected = null;
let lastMove = null;
let modelSession = null;
let modelLabel = "No model loaded";
let thinking = false;
let watching = false;
let watchGeneration = 0;
let pendingAnimation = null;
const uiDefaults={theme:"light",boardTheme:"classic",orientation:"white",coordinates:true,legalHints:true,animations:true,animationSpeed:"normal",watchDelay:"500",simulations:32,cpuct:1.5};
let uiPreferences={...uiDefaults};
function loadUiPreferences(){
  try{uiPreferences={...uiDefaults,...JSON.parse(localStorage.getItem("rlchess-cloud-ui")||"{}")};}
  catch{uiPreferences={...uiDefaults};}
}
function saveUiPreferences(){
  try{localStorage.setItem("rlchess-cloud-ui",JSON.stringify(uiPreferences));}catch{}
}
function getPUCT(){
  const value=Number(document.getElementById("cpuct").value);
  return Number.isFinite(value)?Math.min(4,Math.max(.5,value)):1.5;
}
function applyUiPreferences(){
  document.body.dataset.theme=uiPreferences.theme;
  document.body.dataset.boardTheme=uiPreferences.boardTheme;
  boardEl.classList.toggle("hide-coordinates",!uiPreferences.coordinates);
  boardEl.classList.toggle("hide-legal-hints",!uiPreferences.legalHints);
  document.getElementById("theme-toggle").textContent=uiPreferences.theme==="light"?"Dark mode":"Light mode";
  document.getElementById("board-theme").value=uiPreferences.boardTheme;
  document.getElementById("board-orientation").value=uiPreferences.orientation;
  document.getElementById("show-coordinates").checked=uiPreferences.coordinates;
  document.getElementById("show-legal-hints").checked=uiPreferences.legalHints;
  document.getElementById("move-animations").checked=uiPreferences.animations;
  document.getElementById("animation-speed").value=uiPreferences.animationSpeed;
  document.getElementById("watch-delay").value=uiPreferences.watchDelay;
  document.getElementById("simulations").value=uiPreferences.simulations;
  document.getElementById("cpuct").value=uiPreferences.cpuct;
}
function bindUiPreferences(){
  document.getElementById("theme-toggle").addEventListener("click",()=>{
    uiPreferences.theme=uiPreferences.theme==="light"?"dark":"light";
    saveUiPreferences();applyUiPreferences();
  });
  const controls={
    "board-theme":"boardTheme","board-orientation":"orientation",
    "show-coordinates":"coordinates","show-legal-hints":"legalHints",
    "move-animations":"animations","animation-speed":"animationSpeed","watch-delay":"watchDelay"
  };
  for(const [id,key] of Object.entries(controls)){
    document.getElementById(id).addEventListener("change",event=>{
      uiPreferences[key]=event.target.type==="checkbox"?event.target.checked:event.target.value;
      saveUiPreferences();applyUiPreferences();render();
    });
  }
  const updateSearchValues=()=>{
    uiPreferences.simulations=Number(document.getElementById("simulations").value);
    uiPreferences.cpuct=Number(document.getElementById("cpuct").value);
    document.getElementById("simulations-value").textContent=String(uiPreferences.simulations);
    document.getElementById("cpuct-value").textContent=uiPreferences.cpuct.toFixed(1);
    saveUiPreferences();
  };
  document.getElementById("simulations").addEventListener("input",updateSearchValues);
  document.getElementById("cpuct").addEventListener("input",updateSearchValues);
  updateSearchValues();
}

if (window.ort) {
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.wasmPaths = "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.20.1/dist/";
  ort.env.logLevel = "error";
}

function say(message) {
  statusEl.textContent = message;
  engineStateEl.textContent = message;
}

function squareIndex(square) {
  const file = square.charCodeAt(0) - 97;
  const rank = Number(square[1]) - 1;
  return rank * 8 + file;
}

function encodeMove(move) {
  const from = squareIndex(move.from);
  const to = squareIndex(move.to);
  const promotion = move.promotion ? promotionCodes[move.promotion] : 0;
  return (from * 64 + to) * 5 + promotion;
}

function encodeBoard(position) {
  const output = new Float32Array(19 * 64);
  const rows = position.board();
  for (let row = 0; row < 8; row++) {
    const rank = 7 - row;
    for (let file = 0; file < 8; file++) {
      const piece = rows[row][file];
      if (!piece) continue;
      const channel = (piece.color === "w" ? 0 : 6) + pieceTypes[piece.type] - 1;
      output[channel * 64 + rank * 8 + file] = 1;
    }
  }

  const fen = position.fen().split(" ");
  if (fen[1] === "w") output.fill(1, 12 * 64, 13 * 64);
  const castling = fen[2] || "-";
  if (castling.includes("K")) output.fill(1, 13 * 64, 14 * 64);
  if (castling.includes("Q")) output.fill(1, 14 * 64, 15 * 64);
  if (castling.includes("k")) output.fill(1, 15 * 64, 16 * 64);
  if (castling.includes("q")) output.fill(1, 16 * 64, 17 * 64);
  if (fen[3] && fen[3] !== "-") {
    output[17 * 64 + squareIndex(fen[3])] = 1;
  }
  output.fill(Math.min(Number(fen[4] || 0), 100) / 100, 18 * 64, 19 * 64);
  return output;
}

async function evaluate(position) {
  const data = encodeBoard(position);
  const tensor = new ort.Tensor("float32", data, [1, 19, 8, 8]);
  const result = await modelSession.run({[modelSession.inputNames[0]]: tensor});
  const policy = result.policy_logits.data;
  const value = Number(result.value.data[0]);
  return {policy, value};
}

function terminalValue(position) {
  if (!position.isGameOver()) return null;
  return position.isCheckmate() ? -1 : 0;
}

function makeChild(parent, move, prior) {
  const childBoard = new Chess(parent.position.fen());
  const nextMove = {from:move.from,to:move.to};
  if (move.promotion) nextMove.promotion = move.promotion;
  childBoard.move(nextMove);
  return {
    position: childBoard, move, prior, visits:0, valueSum:0,
    expanded:false, children:[]
  };
}

function expand(node, logits) {
  const legalMoves = node.position.moves({verbose:true});
  if (!legalMoves.length) {
    node.expanded = true;
    return;
  }
  const values = legalMoves.map(move => Number(logits[encodeMove(move)]));
  const max = Math.max(...values);
  const weights = values.map(value => Math.exp(Math.max(-50, Math.min(50, value - max))));
  const total = weights.reduce((sum, weight) => sum + weight, 0) || 1;
  node.children = legalMoves.map((move, index) => makeChild(node, move, weights[index] / total));
  node.expanded = true;
}

function selectChild(node, cPuct = getPUCT()) {
  const scale = Math.sqrt(Math.max(1, node.visits));
  let selectedChild = null;
  let bestScore = -Infinity;
  for (const child of node.children) {
    const q = child.visits ? -child.valueSum / child.visits : 0;
    const u = cPuct * child.prior * scale / (1 + child.visits);
    const score = q + u;
    if (score > bestScore) {
      bestScore = score;
      selectedChild = child;
    }
  }
  return selectedChild;
}

async function search(rootPosition, simulations) {
  const root = {
    position:new Chess(rootPosition.fen()), move:null, prior:1,
    visits:0,valueSum:0,expanded:false,children:[]
  };
  const first = await evaluate(root.position);
  expand(root, first.policy);

  for (let i = 0; i < simulations; i++) {
    let node = root;
    const path = [node];

    while (node.expanded && node.children.length) {
      node = selectChild(node, getPUCT());
      path.push(node);
      if (node.position.isGameOver()) break;
    }

    let value = terminalValue(node.position);
    if (value === null) {
      const output = await evaluate(node.position);
      value = output.value;
      if (!node.expanded) expand(node, output.policy);
    }

    for (let j = path.length - 1; j >= 0; j--) {
      path[j].visits += 1;
      path[j].valueSum += value;
      value = -value;
    }
    if (i % 8 === 7) {
      statusEl.textContent = "RLChess is searching… " + (i + 1) + "/" + simulations;
      await new Promise(resolve => setTimeout(resolve, 0));
    }
  }

  root.children.sort((a,b) => b.visits - a.visits);
  return root.children[0]?.move || null;
}

function render() {
  const rows = game.board();
  const legalFrom = selected && uiPreferences.legalHints ? game.moves({square:selected,verbose:true}).map(move=>move.to) : [];
  const moveToAnimate = pendingAnimation;
  const oldOrigin = moveToAnimate
    ? boardEl.querySelector('[data-square="' + moveToAnimate.from + '"] .piece')
    : null;
  const oldRect = oldOrigin ? oldOrigin.getBoundingClientRect() : null;
  pendingAnimation = null;
  boardEl.innerHTML = "";
  const ranks=uiPreferences.orientation==="black"?[1,2,3,4,5,6,7,8]:[8,7,6,5,4,3,2,1];
  const files=uiPreferences.orientation==="black"?[..."hgfedcba"]:[..."abcdefgh"];
  for(const rank of ranks){
    for(const fileLetter of files){
      const file="abcdefgh".indexOf(fileLetter);
      const square=fileLetter+rank;
      const piece=rows[8-rank][file];
      const button=document.createElement("button");
      button.type="button";button.dataset.square=square;
      button.className="square "+((rank+file)%2===0?"light":"dark");
      if(square===selected)button.classList.add("selected");
      if(lastMove&&(square===lastMove.from||square===lastMove.to))button.classList.add("last");
      if(legalFrom.includes(square))button.classList.add(piece?"capture":"legal");
      const rankEdge=file===0;
      const fileEdge=rank===1;
      if(uiPreferences.coordinates&&rankEdge){
        const coordinate=document.createElement("span");coordinate.className="coord";coordinate.textContent=String(rank);
        if(uiPreferences.orientation==="black"){coordinate.style.left="auto";coordinate.style.right="4px";}
        button.appendChild(coordinate);
      }
      if(uiPreferences.coordinates&&fileEdge){
        const coordinate=document.createElement("span");coordinate.className="coord";coordinate.textContent=fileLetter;
        if(uiPreferences.orientation==="white"){coordinate.style.left="auto";coordinate.style.right="4px";coordinate.style.top="auto";coordinate.style.bottom="3px";}
        else{coordinate.style.left="4px";coordinate.style.right="auto";coordinate.style.top="3px";coordinate.style.bottom="auto";}
        button.appendChild(coordinate);
      }
      if(piece){
        const glyph=document.createElement("span");
        glyph.className="piece "+(piece.color==="w"?"white-piece":"black-piece");
        glyph.textContent=glyphs[piece.color+piece.type];
        button.appendChild(glyph);
      }
      button.addEventListener("click",()=>onSquare(square,piece));
      boardEl.appendChild(button);
    }
  }

  if (oldRect && moveToAnimate && uiPreferences.animations && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    const destination = boardEl.querySelector('[data-square="' + moveToAnimate.to + '"] .piece');
    if (destination) {
      const newRect = destination.getBoundingClientRect();
      const dx = oldRect.left - newRect.left;
      const dy = oldRect.top - newRect.top;
      if (Number.isFinite(dx) && Number.isFinite(dy)) {
        destination.animate(
          [{transform:"translate(" + dx + "px," + dy + "px)"},{transform:"translate(0,0)"}],
          {duration:uiPreferences.animationSpeed==="fast"?150:uiPreferences.animationSpeed==="slow"?420:260,easing:"cubic-bezier(.2,.8,.2,1)"}
        );
      }
    }
  }

  if (game.isGameOver()) {
    say(game.isCheckmate() ? (game.turn() === "w" ? "Checkmate. RLChess wins." : "Checkmate. You win.") : "Game drawn.");
  } else if (watching) {
    statusEl.textContent = "Spectating · RLChess is playing both sides.";
  } else if (!thinking) {
    statusEl.textContent = game.turn() === "w" ? "Your move. Select a white piece." : "RLChess to move.";
  }
}

async function onSquare(square, piece) {
  if (thinking || watching || !modelSession || game.isGameOver() || game.turn() !== "w") return;
  if (selected) {
    const candidates = game.moves({square:selected,verbose:true}).filter(move => move.to === square);
    if (candidates.length) {
      const move = candidates.find(item => item.promotion === "q") || candidates[0];
      const playerMove = {from:move.from,to:move.to};
      if (move.promotion) playerMove.promotion = move.promotion;
      const result = game.move(playerMove);
      lastMove = result;
      pendingAnimation = result;
      selected = null;
      render();
      if (!game.isGameOver()) await botTurn();
      return;
    }
  }
  if (piece && piece.color === "w") selected = square;
  else selected = null;
  render();
}

async function botTurn() {
  if (!modelSession || game.isGameOver()) return;
  thinking = true;
  newGameButton.disabled = true;
  statusEl.textContent = "RLChess is thinking…";
  try {
    const requested = Number(document.getElementById("simulations").value);
    const simulations = Math.max(4, Math.min(128, Number.isFinite(requested) ? requested : 32));
    const move = await search(game, simulations);
    if (move) {
      const aiMove = {from:move.from,to:move.to};
      if (move.promotion) aiMove.promotion = move.promotion;
      lastMove = game.move(aiMove);
      pendingAnimation = lastMove;
    }
  } catch (error) {
    say("Search failed: " + error.message);
  } finally {
    thinking = false;
    newGameButton.disabled = !modelSession;
    render();
  }
}

async function installModel(source, label) {
  if (!window.ort) throw new Error("ONNX Runtime Web did not load. Check your internet connection and reload this page.");
  loadUrlButton.disabled = true;
  say("Loading ONNX model…");
  try {
    const session = await ort.InferenceSession.create(source, {executionProviders:["wasm"]});
    if (!session.inputNames.length || !session.outputNames.includes("policy_logits") || !session.outputNames.includes("value")) {
      await session.release();
      throw new Error("This ONNX file does not have the RLChess model outputs.");
    }
    const probe = new ort.Tensor("float32", new Float32Array(19 * 64), [1, 19, 8, 8]);
    const probeResult = await session.run({[session.inputNames[0]]: probe});
    if (probeResult.policy_logits.data.length !== 20480 || !probeResult.value.data.length ||
        !Number.isFinite(Number(probeResult.value.data[0]))) {
      await session.release();
      throw new Error("Model shape mismatch. Export it with scripts/export_onnx.py from this RLChess version.");
    }
    modelSession = session;
    modelLabel = label;
    document.getElementById("model-name").textContent = modelLabel;
    engineStateEl.textContent = "Ready · " + modelLabel;
    newGameButton.disabled = false;
    watchButton.disabled = false;
    say("Model loaded. Start a new game or make your first move.");
    render();
  } finally {
    loadUrlButton.disabled = false;
  }
}

loadUrlButton.addEventListener("click", async () => {
  const url = document.getElementById("model-url").value.trim();
  if (!url) return say("Enter a public ONNX URL.");
  try {
    loadUrlButton.disabled = true;
    say("Downloading model from GitHub…");
    const response = await fetch(url);
    if (!response.ok) throw new Error("Model download failed (" + response.status + "). Upload models/rlchess.onnx to GitHub first.");
    const buffer = await response.arrayBuffer();
    await installModel(buffer, "GitHub model · " + (buffer.byteLength / 1024 / 1024).toFixed(1) + " MB");
  } catch (error) {
    say(error.message);
  } finally {
    loadUrlButton.disabled = false;
  }
});

fileInput.addEventListener("change", async () => {
  const file = fileInput.files?.[0];
  if (!file) return;
  try {
    await installModel(await file.arrayBuffer(), file.name);
  } catch (error) {
    say(error.message);
  }
  fileInput.value = "";
});

async function spectatorTurn(generation) {
  if (!watching || generation !== watchGeneration || !modelSession || game.isGameOver()) {
    if (game.isGameOver()) stopSpectating();
    return;
  }
  thinking = true;
  statusEl.textContent = "RLChess is thinking…";
  try {
    const requested = Number(document.getElementById("simulations").value);
    const simulations = Math.max(4, Math.min(128, Number.isFinite(requested) ? requested : 32));
    const move = await search(game, simulations);
    if (!watching || generation !== watchGeneration) return;
    if (!move) {
      stopSpectating();
      return;
    }
    const aiMove = {from:move.from,to:move.to};
    if (move.promotion) aiMove.promotion = move.promotion;
    lastMove = game.move(aiMove);
    pendingAnimation = lastMove;
    render();
  } catch (error) {
    say("Spectator mode stopped: " + error.message);
    stopSpectating();
  } finally {
    thinking = false;
  }
  if (watching && generation === watchGeneration && !game.isGameOver()) {
    window.setTimeout(() => spectatorTurn(generation), Number(uiPreferences.watchDelay)||500);
  } else if (game.isGameOver()) {
    stopSpectating();
  }
}

function stopSpectating() {
  watching = false;
  watchGeneration += 1;
  watchButton.textContent = "Watch RLChess vs itself";
  newGameButton.disabled = !modelSession;
  if (!game.isGameOver()) statusEl.textContent = "Spectator paused. Start watching to begin a new match.";
}

async function toggleSpectating() {
  if (watching) {
    stopSpectating();
    return;
  }
  if (!modelSession) return say("Load a trained ONNX model first.");
  game = new Chess();
  selected = null;
  lastMove = null;
  pendingAnimation = null;
  watching = true;
  watchGeneration += 1;
  const generation = watchGeneration;
  watchButton.textContent = "Stop watching";
  newGameButton.disabled = true;
  render();
  await spectatorTurn(generation);
}

newGameButton.addEventListener("click", () => {
  if (thinking) return;
  stopSpectating();
  game = new Chess();
  selected = null;
  lastMove = null;
  pendingAnimation = null;
  render();
});
watchButton.addEventListener("click", toggleSpectating);

loadUiPreferences();
bindUiPreferences();
applyUiPreferences();
render();
