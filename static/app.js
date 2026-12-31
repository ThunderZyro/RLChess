const boardEl=document.getElementById("board");
const statusEl=document.getElementById("game-status");
const pieceGlyph={K:"♔",Q:"♕",R:"♖",B:"♗",N:"♘",P:"♙",k:"♚",q:"♛",r:"♜",b:"♝",n:"♞",p:"♟"};
let game=null,selected=null,settings={},watching=false,watchGeneration=0,watchMode="rlchess",pendingAnimation=null;
const uiDefaults={theme:"light",boardTheme:"classic",orientation:"white",coordinates:true,legalHints:true,animations:true,animationSpeed:"normal",watchDelay:"550"};
let uiPreferences={...uiDefaults};
function loadUiPreferences(){
  try{uiPreferences={...uiDefaults,...JSON.parse(localStorage.getItem("rlchess-ui")||"{}")};}
  catch{uiPreferences={...uiDefaults};}
}
function saveUiPreferences(){
  try{localStorage.setItem("rlchess-ui",JSON.stringify(uiPreferences));}catch{}
}
function applyUiPreferences(){
  document.body.dataset.theme=uiPreferences.theme;
  document.body.dataset.boardTheme=uiPreferences.boardTheme;
  boardEl.classList.toggle("hide-coordinates",!uiPreferences.coordinates);
  boardEl.classList.toggle("hide-legal-hints",!uiPreferences.legalHints);
  const themeButton=document.getElementById("theme-toggle");
  themeButton.textContent=uiPreferences.theme==="light"?"Dark mode":"Light mode";
  document.getElementById("board-theme").value=uiPreferences.boardTheme;
  document.getElementById("board-orientation").value=uiPreferences.orientation;
  document.getElementById("show-coordinates").checked=uiPreferences.coordinates;
  document.getElementById("show-legal-hints").checked=uiPreferences.legalHints;
  document.getElementById("move-animations").checked=uiPreferences.animations;
  document.getElementById("animation-speed").value=uiPreferences.animationSpeed;
  document.getElementById("watch-delay").value=uiPreferences.watchDelay;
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
}

async function api(url,options={}) {
  const response=await fetch(url,{headers:{"Content-Type":"application/json",...(options.headers||{})},...options});
  const data=await response.json().catch(()=>({}));
  if(!response.ok) throw new Error(data.detail||"Request failed");
  return data;
}
function parseFen(fen){
  const rows=fen.split(" ")[0].split("/");
  const squares={};
  rows.forEach((row,r)=>{
    let file=0;
    for(const token of row){
      if(/[1-8]/.test(token)){file+=Number(token);continue;}
      const rank=8-r, square="abcdefgh"[file]+rank;
      squares[square]=token;file++;
    }
  });
  return squares;
}
function render(){
  if(!game)return;
  const pieces=parseFen(game.fen);
  const legalFrom=selected&&uiPreferences.legalHints?game.legal_moves.filter(m=>m.startsWith(selected)).map(m=>m.slice(2,4)):[];
  const lastFrom=game.last_move?.slice(0,2),lastTo=game.last_move?.slice(2,4);
  const moveToAnimate=pendingAnimation;
  const oldOrigin=moveToAnimate?boardEl.querySelector('[data-square="'+moveToAnimate.from+'"] .piece'):null;
  const oldRect=oldOrigin?oldOrigin.getBoundingClientRect():null;
  pendingAnimation=null;
  boardEl.innerHTML="";
  const ranks=uiPreferences.orientation==="black"?[1,2,3,4,5,6,7,8]:[8,7,6,5,4,3,2,1];
  const files=uiPreferences.orientation==="black"?[..."hgfedcba"]:[..."abcdefgh"];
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
      const rankEdge=uiPreferences.orientation==="white"?file===0:file===7;
      const fileEdge=uiPreferences.orientation==="white"?rank===1:rank===8;
      if(uiPreferences.coordinates&&rankEdge){
        const c=document.createElement("span");c.className="coord";c.textContent=rank;
        if(uiPreferences.orientation==="black"){c.style.left="auto";c.style.right="4px";}
        el.appendChild(c);
      }
      if(uiPreferences.coordinates&&fileEdge){
        const c=document.createElement("span");c.className="coord";c.textContent=fileLetter;
        c.style.left="auto";c.style.right="4px";c.style.top="auto";c.style.bottom="3px";
        if(uiPreferences.orientation==="black"){c.style.right="auto";c.style.left="4px";}
        el.appendChild(c);
      }
      if(piece){const glyph=document.createElement("span");glyph.className="piece "+(piece===piece.toUpperCase()?"white-piece":"black-piece");glyph.textContent=pieceGlyph[piece];el.appendChild(glyph);}
      el.addEventListener("click",()=>onSquare(square,piece));
      boardEl.appendChild(el);
    }
  }
  if(oldRect&&moveToAnimate&&uiPreferences.animations&&!window.matchMedia("(prefers-reduced-motion: reduce)").matches){
    const destination=boardEl.querySelector('[data-square="'+moveToAnimate.to+'"] .piece');
    if(destination){
      const newRect=destination.getBoundingClientRect();
      const dx=oldRect.left-newRect.left,dy=oldRect.top-newRect.top;
      if(Number.isFinite(dx)&&Number.isFinite(dy)){
        destination.animate(
          [{transform:"translate("+dx+"px,"+dy+"px)"},{transform:"translate(0,0)"}],
          {duration:uiPreferences.animationSpeed==="fast"?150:uiPreferences.animationSpeed==="slow"?420:260,easing:"cubic-bezier(.2,.8,.2,1)"}
        );
      }
    }
  }
  if(game.game_over)statusEl.textContent="Game over · "+game.result;
  else if(watching)statusEl.textContent="Watching: "+(watchMode==="stockfish"?"RLChess vs Stockfish":"RLChess self-play");
  else statusEl.textContent=game.turn==="white"?"Your move. Select a piece.":"RLChess is thinking…";
  document.getElementById("last-move").textContent=game.last_move?"Last move: "+game.last_move:"No moves yet";
}
async function onSquare(square,piece){
  if(!game||watching||game.game_over||game.turn!=="white")return;
  if(selected){
    const move=game.legal_moves.find(m=>m.startsWith(selected+square));
    if(move){
      selected=null;statusEl.textContent="RLChess is thinking…";
      try{
        game=await api("/api/game/move",{method:"POST",body:JSON.stringify({move})});
        if(game.last_move)pendingAnimation={from:game.last_move.slice(0,2),to:game.last_move.slice(2,4)};
        render();
      }
      catch(error){statusEl.textContent=error.message;render();}
      return;
    }
  }
  if(piece&&piece===piece.toUpperCase()){selected=square;}else{selected=null;}
  render();
}
function stopWatching(){
  watching=false;
  watchGeneration++;
  const button=document.getElementById("watch-toggle");
  if(button)button.textContent="Watch AI vs AI";
}
async function newGame(){
  stopWatching();
  game=await api("/api/game/new",{method:"POST"});
  selected=null;
  pendingAnimation=null;
  render();
}
async function watchNextTurn(generation){
  if(!watching||generation!==watchGeneration||!game||game.game_over){
    if(game?.game_over)stopWatching();
    return;
  }
  const engine=watchMode==="stockfish"&&game.turn==="black"?"stockfish":"rlchess";
  try{
    const next=await api("/api/game/ai-move",{
      method:"POST",
      body:JSON.stringify({engine})
    });
    if(!watching||generation!==watchGeneration)return;
    game=next;
    if(game.last_move)pendingAnimation={from:game.last_move.slice(0,2),to:game.last_move.slice(2,4)};
    render();
    if(game.game_over){
      stopWatching();
      statusEl.textContent="Spectator game finished · "+game.result;
      return;
    }
    window.setTimeout(()=>watchNextTurn(generation),Number(uiPreferences.watchDelay)||550);
  }catch(error){
    statusEl.textContent=error.message;
    stopWatching();
  }
}
async function toggleWatching(){
  if(watching){
    stopWatching();
    statusEl.textContent="Spectator paused. Press Watch AI vs AI to start a new game.";
    return;
  }
  watchMode=document.getElementById("watch-opponent").value;
  try{
    if(watchMode==="stockfish"&&(!settings.stockfish_enabled||!settings.stockfish_path)){
      throw new Error("Configure and enable Stockfish in Settings before starting this match.");
    }
    game=await api("/api/game/new",{method:"POST"});
    selected=null;
    watching=true;
    watchGeneration++;
    document.getElementById("watch-toggle").textContent="Stop watching";
    render();
    watchNextTurn(watchGeneration);
  }catch(error){
    statusEl.textContent=error.message;
  }
}
async function loadSettings(){
  settings=await api("/api/settings");
  const form=document.getElementById("settings-form");form.innerHTML="";
  const fields=[
    ["device","Device","select",["auto","cpu","cuda","mps"]],
    ["network_channels","Network channels","number"],["residual_blocks","Residual blocks","number"],
    ["mcts_simulations","MCTS simulations","number"],["c_puct","PUCT exploration","number"],
    ["temperature","Self-play temperature","number"],["temperature_moves","Randomized opening plies","number"],
    ["learning_rate","Learning rate","number"],["weight_decay","Weight decay","number"],
    ["batch_size","Batch size","number"],["train_steps","Training steps","number"],
    ["self_play_games","Self-play games per run","number"],["max_game_plies","Maximum game plies","number"],
    ["replay_max_samples","Replay samples to load","number"],
    ["stockfish_enabled","Enable Stockfish","checkbox"],["stockfish_opponent","Use Stockfish as opponent","checkbox"],
    ["stockfish_path","Stockfish executable path","text"],["stockfish_time_limit","Stockfish time (seconds)","number"],
    ["stockfish_elo","Stockfish strength (Elo)","number"],
    ["model_path","Model checkpoint path","text"],["replay_path","Replay data path","text"]
  ];
  fields.forEach(([key,label,type,options])=>{
    const wrap=document.createElement("div");wrap.className="field"+(type==="text"?" wide":"")+(type==="checkbox"?" check-field":"");
    const lab=document.createElement("label");lab.textContent=label;lab.htmlFor="setting-"+key;wrap.appendChild(lab);
    let input;
    if(type==="select"){
      input=document.createElement("select");
      options.forEach(value=>{const opt=document.createElement("option");opt.value=value;opt.textContent=value;input.appendChild(opt);});
    }else{input=document.createElement("input");input.type=type;if(type==="number")input.step="any";}
    input.id="setting-"+key;input.name=key;
    if(type==="checkbox")input.checked=Boolean(settings[key]);else input.value=settings[key];
    wrap.appendChild(input);form.appendChild(wrap);
  });
}
async function saveSettings(){
  const form=document.getElementById("settings-form"),changes={};
  form.querySelectorAll("input,select").forEach(input=>{
    const key=input.name;
    if(input.type==="checkbox")changes[key]=input.checked;
    else if(input.type==="number")changes[key]=Number(input.value);
    else changes[key]=input.value;
  });
  try{const result=await api("/api/settings",{method:"PUT",body:JSON.stringify(changes)});settings=result.settings;document.getElementById("settings-message").textContent=result.architecture_reloaded?"Saved. Network architecture changed; a fresh model is loaded.":"Settings saved locally.";}
  catch(error){document.getElementById("settings-message").textContent=error.message;}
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
async function launch(path){
  try{await api(path,{method:"POST"});await refreshTask();}
  catch(error){document.getElementById("task-message").textContent=error.message;}
}
document.getElementById("new-game").addEventListener("click",()=>newGame().catch(e=>statusEl.textContent=e.message));
document.getElementById("watch-toggle").addEventListener("click",toggleWatching);
document.getElementById("save-settings").addEventListener("click",saveSettings);
document.getElementById("selfplay").addEventListener("click",()=>launch("/api/selfplay/start"));
document.getElementById("train").addEventListener("click",()=>launch("/api/training/start"));
document.getElementById("stop-task").addEventListener("click",()=>launch("/api/training/stop"));
document.getElementById("check-stockfish").addEventListener("click",async()=>{
  const message=document.getElementById("settings-message");
  try{const result=await api("/api/stockfish/check",{method:"POST"});message.textContent="Connected: "+result.engine;}
  catch(error){message.textContent=error.message;}
});
document.getElementById("pgn-file").addEventListener("change",async event=>{
  const file=event.target.files[0];if(!file)return;
  const data=new FormData();data.append("file",file);
  try{const response=await fetch("/api/data/import-pgn",{method:"POST",body:data});const result=await response.json();if(!response.ok)throw new Error(result.detail||"Upload failed");document.getElementById("task-message").textContent="Imported "+result.games+" games and "+result.positions+" positions.";}
  catch(error){document.getElementById("task-message").textContent=error.message;}
  event.target.value="";
});
document.getElementById("stockfish-evaluate").addEventListener("click",async()=>{
  const message=document.getElementById("last-move");
  try{
    if(!game)throw new Error("Start a game first.");
    const result=await api("/api/stockfish/evaluate",{method:"POST",body:JSON.stringify({fen:game.fen})});
    const score=result.score_cp_from_side_to_move;
    message.textContent="Stockfish: "+(score>0?"+":"")+score+" cp · side to move";
  }catch(error){message.textContent=error.message;}
});
document.getElementById("copy-pgn").addEventListener("click",async()=>{
  try{const data=await api("/api/game");await navigator.clipboard.writeText(data.pgn);document.getElementById("last-move").textContent="PGN copied";}
  catch(error){document.getElementById("last-move").textContent=error.message;}
});
loadUiPreferences();bindUiPreferences();applyUiPreferences();
async function init(){
  try{
    const health=await api("/api/health");
    document.getElementById("connection").textContent="Local server connected";
    document.getElementById("device").textContent=health.device;
    if(health.checkpoint_exists)document.getElementById("bot-status").textContent="TRAINED";
    game=await api("/api/game");render();await loadSettings();await refreshTask();
  }catch(error){document.getElementById("connection").textContent=error.message;}
}
init();setInterval(refreshTask,2000);
