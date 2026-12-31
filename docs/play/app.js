"use strict";
const API_BASE=location.hostname==="thunderzyro.github.io"?"http://127.0.0.1:8000":"";

const boardEl=document.getElementById("board");
const statusEl=document.getElementById("game-status");
const modeNames={rlchess:"RLChess vs You",stockfish:"Stockfish vs You",match:"RLChess vs Stockfish"};
const uiDefaults={theme:"claude",orientation:"white",coordinates:true,legalHints:true,animations:true,animationSpeed:"normal",watchDelay:"550"};
let ui={...uiDefaults};
let settings={};
let game=null;
let selected=null;
let mode="rlchess";
let watching=false;
let watchGeneration=0;
let pendingAnimation=null;
let taskTimer=null;

async function api(url,options={}){
  const response=await fetch(API_BASE+url,{headers:{"Content-Type":"application/json",...(options.headers||{})},...options});
  const data=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error(data.detail||"Request failed");
  return data;
}
function saveUi(){
  try{localStorage.setItem("rlchess-ui",JSON.stringify(ui));}catch{}
}
function loadUi(){
  try{ui={...uiDefaults,...JSON.parse(localStorage.getItem("rlchess-ui")||"{}")};}catch{ui={...uiDefaults};}
  applyUi();
}
function applyUi(){
  document.body.dataset.theme=ui.theme;
  boardEl.classList.toggle("hide-coordinates",!ui.coordinates);
  boardEl.classList.toggle("hide-legal-hints",!ui.legalHints);
  document.getElementById("theme").value=ui.theme;
  document.getElementById("board-orientation").value=ui.orientation;
  document.getElementById("show-coordinates").checked=ui.coordinates;
  document.getElementById("show-legal-hints").checked=ui.legalHints;
  document.getElementById("move-animations").checked=ui.animations;
  document.getElementById("animation-speed").value=ui.animationSpeed;
  document.getElementById("watch-delay").value=ui.watchDelay;
}
function setStatus(message){
  statusEl.textContent=message;
  document.getElementById("turn-dot").style.background=message.toLowerCase().includes("error")?"#b85e54":"var(--accent)";
}
function parseFen(fen){
  const rows=fen.split(" ")[0].split("/");
  const squares={};
  rows.forEach((row,r)=>{
    let file=0;
    for(const token of row){
      if(/[1-8]/.test(token)){file+=Number(token);continue;}
      squares["abcdefgh"[file]+(8-r)]=token;file++;
    }
  });
  return squares;
}
function currentPlayerNames(){
  if(mode==="match")return {top:["Stockfish","Black · External UCI engine","BLACK"],bottom:["RLChess","White · Policy + Value + MCTS","WHITE"]};
  if(mode==="stockfish")return {top:["Stockfish","Black · External UCI engine","BLACK"],bottom:["You","White · Local player","WHITE"]};
  return {top:["RLChess","Black · Policy + Value + MCTS","BLACK"],bottom:["You","White · Local player","WHITE"]};
}
function updateModeView(){
  document.querySelectorAll(".mode-button").forEach(button=>{
    button.classList.toggle("active",button.dataset.mode===mode);
    button.setAttribute("aria-pressed",String(button.dataset.mode===mode));
  });
  const players=currentPlayerNames();
  for(const [id,values] of [["top-player",players.top],["bottom-player",players.bottom]]){
    const root=document.getElementById(id);
    root.querySelector(".player-avatar").textContent=values[0]==="You"?"♔":values[0]==="Stockfish"?"♜":"♚";
    root.querySelector(".player-details strong").textContent=values[0];
    root.querySelector(".player-details small").textContent=values[1];
    root.querySelector(".player-side").textContent=values[2];
  }
  document.getElementById("match-title").textContent=modeNames[mode];
  const descriptions={
    rlchess:"Play against the locally running RLChess policy/value network. A fresh network is created automatically when no checkpoint exists.",
    stockfish:"Play against the Stockfish UCI engine configured in Settings.",
    match:"Watch RLChess play White against Stockfish as Black. Both engines move automatically."
  };
  document.getElementById("match-description").textContent=descriptions[mode];
  document.getElementById("engine-name").textContent=mode==="stockfish"?"Stockfish":mode==="match"?"RLChess + Stockfish":"RLChess";
  document.getElementById("engine-description").textContent=mode==="rlchess"?"Fresh network starts automatically. No model upload or loading required.":mode==="stockfish"?"External Stockfish engine selected.":"Engine match: RLChess plays White; Stockfish plays Black.";
}
function render(){
  if(!game)return;
  const pieces=parseFen(game.fen);
  const legalFrom=selected&&ui.legalHints?game.legal_moves.filter(m=>m.startsWith(selected)).map(m=>m.slice(2,4)):[];
  const lastFrom=game.last_move?.slice(0,2),lastTo=game.last_move?.slice(2,4);
  const moveToAnimate=pendingAnimation;
  const oldOrigin=moveToAnimate?boardEl.querySelector('[data-square="'+moveToAnimate.from+'"] .piece'):null;
  const oldRect=oldOrigin?oldOrigin.getBoundingClientRect():null;
  pendingAnimation=null;
  boardEl.innerHTML="";
  const ranks=ui.orientation==="black"?[1,2,3,4,5,6,7,8]:[8,7,6,5,4,3,2,1];
  const files=ui.orientation==="black"?[..."hgfedcba"]:[..."abcdefgh"];
  for(const rank of ranks){
    for(const fileLetter of files){
      const file="abcdefgh".indexOf(fileLetter);
      const square=fileLetter+rank;
      const piece=pieces[square];
      const el=document.createElement("button");
      el.type="button";el.dataset.square=square;
      el.className="square "+((rank+file)%2===0?"light":"dark");
      if(square===selected)el.classList.add("selected");
      if(square===lastFrom||square===lastTo)el.classList.add("last");
      if(legalFrom.includes(square))el.classList.add(piece?"capture":"legal");
      const rankEdge=ui.orientation==="white"?file===0:file===7;
      const fileEdge=ui.orientation==="white"?rank===1:rank===8;
      if(ui.coordinates&&rankEdge){
        const coord=document.createElement("span");coord.className="coord";coord.textContent=rank;
        if(ui.orientation==="black"){coord.style.left="auto";coord.style.right="4px";}
        el.appendChild(coord);
      }
      if(ui.coordinates&&fileEdge){
        const coord=document.createElement("span");coord.className="coord";coord.textContent=fileLetter;
        coord.style.top="auto";coord.style.bottom="3px";
        if(ui.orientation==="white"){coord.style.left="auto";coord.style.right="4px";}
        else{coord.style.left="4px";coord.style.right="auto";}
        el.appendChild(coord);
      }
      if(piece){
        const glyphs={K:"♔",Q:"♕",R:"♖",B:"♗",N:"♘",P:"♙",k:"♚",q:"♛",r:"♜",b:"♝",n:"♞",p:"♟"};
        const glyph=document.createElement("span");
        glyph.className="piece "+(piece===piece.toUpperCase()?"white-piece":"black-piece");
        glyph.textContent=glyphs[piece];el.appendChild(glyph);
      }
      el.addEventListener("click",()=>onSquare(square,piece));
      boardEl.appendChild(el);
    }
  }
  if(oldRect&&moveToAnimate&&ui.animations&&!window.matchMedia("(prefers-reduced-motion: reduce)").matches){
    const destination=boardEl.querySelector('[data-square="'+moveToAnimate.to+'"] .piece');
    if(destination){
      const rect=destination.getBoundingClientRect();
      const dx=oldRect.left-rect.left,dy=oldRect.top-rect.top;
      const duration=ui.animationSpeed==="fast"?150:ui.animationSpeed==="slow"?420:260;
      destination.animate([{transform:"translate("+dx+"px,"+dy+"px)"},{transform:"translate(0,0)"}],{duration,easing:"cubic-bezier(.2,.8,.2,1)"});
    }
  }
  const turn=game.turn==="white"?"White":"Black";
  const moveNumber=Number(game.fen.split(" ")[5]||1);
  const halfMoveCount=moveNumber*2-(game.turn==="white"?2:1);
  document.getElementById("move-count").textContent=String(Math.max(0,halfMoveCount));
  document.getElementById("side-to-move").textContent=turn;
  document.getElementById("last-move").textContent=game.last_move?"Last move · "+game.last_move:"No moves yet";
  if(game.game_over){
    setStatus("Game over · "+game.result);
    document.getElementById("turn-dot").style.background="#6d9b78";
  }else if(watching){
    setStatus("Engine match in progress · "+turn+" to move");
  }else if(mode==="stockfish"&&game.turn==="white"){
    setStatus("Your move · White");
  }else{
    setStatus(game.turn==="white"?"Your move · White":"Engine is thinking…");
  }
}
async function onSquare(square,piece){
  if(!game||watching||game.game_over||game.turn!=="white")return;
  if(selected){
    const move=game.legal_moves.find(m=>m.startsWith(selected+square));
    if(move){
      const uci=move.length===5&&move[4]!=="q"?move.slice(0,4)+"q":move;
      selected=null;setStatus(mode==="stockfish"?"Stockfish is thinking…":"RLChess is thinking…");
      try{
        game=await api("/api/game/move",{method:"POST",body:JSON.stringify({move:uci,engine:mode==="stockfish"?"stockfish":"rlchess"})});
        if(game.last_move)pendingAnimation={from:game.last_move.slice(0,2),to:game.last_move.slice(2,4)};
        render();
      }catch(error){setStatus("Error · "+error.message);render();}
      return;
    }
  }
  selected=piece&&piece===piece.toUpperCase()?square:null;
  render();
}
function stopWatching(){
  watching=false;watchGeneration++;
  const control=document.getElementById("pause-match");
  if(control){control.hidden=mode!=="match";control.textContent="Resume match";}
}
async function watchNextTurn(generation){
  if(!watching||generation!==watchGeneration||!game||game.game_over){
    if(game?.game_over)stopWatching();
    return;
  }
  const engine=game.turn==="white"?"rlchess":"stockfish";
  try{
    const next=await api("/api/game/ai-move",{method:"POST",body:JSON.stringify({engine})});
    if(!watching||generation!==watchGeneration)return;
    game=next;
    if(game.last_move)pendingAnimation={from:game.last_move.slice(0,2),to:game.last_move.slice(2,4)};
    render();
    if(game.game_over){stopWatching();return;}
    window.setTimeout(()=>watchNextTurn(generation),Number(ui.watchDelay)||550);
  }catch(error){
    stopWatching();setStatus("Engine match error · "+error.message);
    if(error.message.toLowerCase().includes("stockfish"))openSettings("stockfish");
  }
}
async function verifyStockfish(){
  if(!settings.stockfish_enabled||!String(settings.stockfish_path||"").trim()){
    throw new Error("Enable Stockfish and set its executable path in Settings → Stockfish.");
  }
  const result=await api("/api/stockfish/check",{method:"POST"});
  return result.engine||"Stockfish";
}
async function selectMode(nextMode){
  if(!["rlchess","stockfish","match"].includes(nextMode))return;
  stopWatching();
  if(nextMode!=="rlchess"){
    try{await verifyStockfish();}
    catch(error){setStatus("Stockfish setup needed · "+error.message);openSettings("stockfish");return;}
  }
  mode=nextMode;selected=null;updateModeView();
  document.getElementById("pause-match").hidden=mode!=="match";
  await newGame();
}
async function newGame(){
  stopWatching();selected=null;pendingAnimation=null;
  try{
    game=await api("/api/game/new",{method:"POST"});
    render();
    if(mode==="match"){
      watching=true;watchGeneration++;
      const generation=watchGeneration;
      const control=document.getElementById("pause-match");
      control.hidden=false;control.textContent="Pause match";
      setStatus("Starting engine match…");
      watchNextTurn(generation);
    }
  }catch(error){setStatus("Could not start game · "+error.message);}
}
function openSettings(tab="appearance"){
  document.getElementById("settings-panel").classList.add("open");
  document.getElementById("settings-panel").setAttribute("aria-hidden","false");
  document.getElementById("settings-backdrop").hidden=false;
  document.getElementById("settings-toggle").setAttribute("aria-expanded","true");
  selectSettingsTab(tab);
}
function closeSettings(){
  document.getElementById("settings-panel").classList.remove("open");
  document.getElementById("settings-panel").setAttribute("aria-hidden","true");
  document.getElementById("settings-backdrop").hidden=true;
  document.getElementById("settings-toggle").setAttribute("aria-expanded","false");
}
function selectSettingsTab(tab){
  document.querySelectorAll(".settings-tab").forEach(button=>button.classList.toggle("active",button.dataset.tab===tab));
  document.querySelectorAll(".settings-content").forEach(section=>section.classList.toggle("active",section.id==="tab-"+tab));
}
function populateSettings(){
  const map={device:"device-setting",network_channels:"network_channels",residual_blocks:"residual_blocks",mcts_simulations:"mcts_simulations",c_puct:"c_puct",temperature:"temperature",temperature_moves:"temperature_moves",learning_rate:"learning_rate",weight_decay:"weight_decay",batch_size:"batch_size",train_steps:"train_steps",self_play_games:"self_play_games",max_game_plies:"max_game_plies",replay_max_samples:"replay_max_samples",stockfish_enabled:"stockfish_enabled",stockfish_path:"stockfish_path",stockfish_time_limit:"stockfish_time_limit",stockfish_elo:"stockfish_elo",model_path:"model_path",replay_path:"replay_path"};
  for(const [key,id] of Object.entries(map)){
    const input=document.getElementById(id);
    if(!input)continue;
    if(input.type==="checkbox")input.checked=Boolean(settings[key]);
    else input.value=settings[key]??"";
  }
}
async function loadSettings(){
  settings=await api("/api/settings");
  populateSettings();
}
async function saveSettings(){
  const changes={
    device:document.getElementById("device-setting").value,
    network_channels:Number(document.getElementById("network_channels").value),
    residual_blocks:Number(document.getElementById("residual_blocks").value),
    mcts_simulations:Number(document.getElementById("mcts_simulations").value),
    c_puct:Number(document.getElementById("c_puct").value),
    temperature:Number(document.getElementById("temperature").value),
    temperature_moves:Number(document.getElementById("temperature_moves").value),
    learning_rate:Number(document.getElementById("learning_rate").value),
    weight_decay:Number(document.getElementById("weight_decay").value),
    batch_size:Number(document.getElementById("batch_size").value),
    train_steps:Number(document.getElementById("train_steps").value),
    self_play_games:Number(document.getElementById("self_play_games").value),
    max_game_plies:Number(document.getElementById("max_game_plies").value),
    replay_max_samples:Number(document.getElementById("replay_max_samples").value),
    stockfish_enabled:document.getElementById("stockfish_enabled").checked,
    stockfish_path:document.getElementById("stockfish_path").value.trim(),
    stockfish_time_limit:Number(document.getElementById("stockfish_time_limit").value),
    stockfish_elo:Number(document.getElementById("stockfish_elo").value),
    model_path:document.getElementById("model_path").value.trim(),
    replay_path:document.getElementById("replay_path").value.trim()
  };
  const message=document.getElementById("settings-message");
  const badge=document.getElementById("saved-indicator");
  badge.textContent="Saving…";
  try{
    const result=await api("/api/settings",{method:"PUT",body:JSON.stringify(changes)});
    settings=result.settings;badge.textContent="Saved";message.textContent="Settings saved.";
    document.getElementById("device-name").textContent=settings.device==="auto"?"Automatic":settings.device.toUpperCase();
    document.getElementById("engine-description").textContent=result.architecture_reloaded?"Network architecture updated.": "Settings saved. No model upload needed to play.";
    document.getElementById("stockfish-message").textContent=settings.stockfish_enabled?"Stockfish enabled. Test the connection before selecting its game mode.":"Stockfish disabled.";
  }catch(error){
    badge.textContent="Not saved";message.textContent=error.message;
  }
}
async function checkStockfish(){
  const message=document.getElementById("stockfish-message");
  try{
    const result=await api("/api/stockfish/check",{method:"POST"});
    message.textContent="Connected · "+(result.engine||"Stockfish");
  }catch(error){message.textContent=error.message;}
}
async function refreshTask(){
  try{
    const task=await api("/api/training/status");
    document.getElementById("task-name").textContent=task.kind||"Ready";
    document.getElementById("task-percent").textContent=(task.progress||0)+"%";
    document.getElementById("task-progress").style.width=(task.progress||0)+"%";
    document.getElementById("task-message").textContent=task.message||"";
  }catch{}
}
async function launchTask(path){
  try{
    await api(path,{method:"POST"});
    await refreshTask();
  }catch(error){document.getElementById("task-message").textContent=error.message;}
}
function bindUI(){
  document.querySelectorAll(".mode-button").forEach(button=>button.addEventListener("click",()=>selectMode(button.dataset.mode)));
  document.getElementById("new-game").addEventListener("click",newGame);
  document.getElementById("pause-match").addEventListener("click",()=>{
    if(mode!=="match")return;
    if(watching){stopWatching();setStatus("Engine match paused.");}
    else if(game?.game_over){newGame();}
    else{watching=true;watchGeneration++;const generation=watchGeneration;document.getElementById("pause-match").textContent="Pause match";watchNextTurn(generation);}
  });
  document.getElementById("settings-toggle").addEventListener("click",()=>{
    if(document.getElementById("settings-panel").classList.contains("open"))closeSettings();
    else openSettings();
  });
  document.getElementById("settings-backdrop").addEventListener("click",closeSettings);
  document.querySelectorAll(".settings-tab").forEach(button=>button.addEventListener("click",()=>selectSettingsTab(button.dataset.tab)));
  document.getElementById("save-settings").addEventListener("click",saveSettings);
  const uiFields={"theme":"theme","board-orientation":"orientation","show-coordinates":"coordinates","show-legal-hints":"legalHints","move-animations":"animations","animation-speed":"animationSpeed","watch-delay":"watchDelay"};
  for(const [id,key] of Object.entries(uiFields)){
    document.getElementById(id).addEventListener("change",event=>{
      ui[key]=event.target.type==="checkbox"?event.target.checked:event.target.value;
      saveUi();applyUi();render();
      document.getElementById("saved-indicator").textContent="Display saved";
    });
  }
  document.getElementById("check-stockfish").addEventListener("click",checkStockfish);
  document.getElementById("selfplay").addEventListener("click",()=>launchTask("/api/selfplay/start"));
  document.getElementById("train").addEventListener("click",()=>launchTask("/api/training/start"));
  document.getElementById("stop-task").addEventListener("click",()=>launchTask("/api/training/stop"));
  document.getElementById("pgn-file").addEventListener("change",async event=>{
    const file=event.target.files?.[0];if(!file)return;
    const data=new FormData();data.append("file",file);
    try{
      const response=await fetch(API_BASE+"/api/data/import-pgn",{method:"POST",body:data});
      const result=await response.json();
      if(!response.ok)throw new Error(result.detail||"Import failed");
      document.getElementById("training-note").textContent="Imported "+result.games+" games and "+result.positions+" positions.";
    }catch(error){document.getElementById("training-note").textContent=error.message;}
    event.target.value="";
  });
  document.getElementById("copy-pgn").addEventListener("click",async()=>{
    try{const data=await api("/api/game");await navigator.clipboard.writeText(data.pgn);document.getElementById("evaluation").textContent="PGN copied";}
    catch(error){document.getElementById("evaluation").textContent=error.message;}
  });
  document.getElementById("stockfish-evaluate").addEventListener("click",async()=>{
    if(!game)return;
    try{
      const result=await api("/api/stockfish/evaluate",{method:"POST",body:JSON.stringify({fen:game.fen})});
      const score=result.score_cp_from_side_to_move;
      document.getElementById("evaluation").textContent="Stockfish "+(score>0?"+":"")+score+" cp";
    }catch(error){document.getElementById("evaluation").textContent=error.message;}
  });
}
async function init(){
  loadUi();bindUI();
  try{
    const health=await api("/api/health");
    document.getElementById("connection").textContent="Local server";
    document.getElementById("device").textContent=health.device;
    document.getElementById("device-name").textContent=health.device;
    await loadSettings();
    if(!health.checkpoint_exists){
      document.getElementById("engine-description").textContent="Fresh untrained network · Automatically initialized · No model upload needed";
    }else{
      document.getElementById("engine-description").textContent="Saved RLChess checkpoint loaded automatically.";
    }
    updateModeView();
    await newGame();
    await refreshTask();
    taskTimer=window.setInterval(refreshTask,2000);
  }catch(error){
    document.getElementById("connection").textContent="Server offline";
    setStatus("Start the local Python server · "+error.message);
  }
}
window.addEventListener("beforeunload",()=>{if(taskTimer)clearInterval(taskTimer);});
init();
