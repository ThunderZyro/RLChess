const boardEl=document.getElementById("board");
const statusEl=document.getElementById("game-status");
const pieceGlyph={K:"♔",Q:"♕",R:"♖",B:"♗",N:"♘",P:"♙",k:"♚",q:"♛",r:"♜",b:"♝",n:"♞",p:"♟"};
let game=null,selected=null,settings={};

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
  const legalFrom=selected?game.legal_moves.filter(m=>m.startsWith(selected)).map(m=>m.slice(2,4)):[];
  const lastFrom=game.last_move?.slice(0,2),lastTo=game.last_move?.slice(2,4);
  boardEl.innerHTML="";
  for(let rank=8;rank>=1;rank--){
    for(let file=0;file<8;file++){
      const square="abcdefgh"[file]+rank;
      const piece=pieces[square];
      const el=document.createElement("button");
      el.className="square "+((rank+file)%2===0?"light":"dark");
      if(square===selected)el.classList.add("selected");
      if(square===lastFrom||square===lastTo)el.classList.add("last");
      if(legalFrom.includes(square))el.classList.add(piece?"capture":"legal");
      if(file===0){const c=document.createElement("span");c.className="coord";c.textContent=rank;el.appendChild(c);}
      if(rank===1){const c=document.createElement("span");c.className="coord";c.textContent="abcdefgh"[file];c.style.left="auto";c.style.right="4px";c.style.top="auto";c.style.bottom="3px";el.appendChild(c);}
      if(piece){const glyph=document.createElement("span");glyph.className="piece "+(piece===piece.toUpperCase()?"white-piece":"black-piece");glyph.textContent=pieceGlyph[piece];el.appendChild(glyph);}
      el.addEventListener("click",()=>onSquare(square,piece));
      boardEl.appendChild(el);
    }
  }
  if(game.game_over)statusEl.textContent="Game over · "+game.result;
  else statusEl.textContent=game.turn==="white"?"Your move. Select a piece.":"RLChess is thinking…";
  document.getElementById("last-move").textContent=game.last_move?"Last move: "+game.last_move:"No moves yet";
}
async function onSquare(square,piece){
  if(!game||game.game_over||game.turn!=="white")return;
  if(selected){
    const move=game.legal_moves.find(m=>m.startsWith(selected+square));
    if(move){
      selected=null;statusEl.textContent="RLChess is thinking…";
      try{game=await api("/api/game/move",{method:"POST",body:JSON.stringify({move})});render();}
      catch(error){statusEl.textContent=error.message;render();}
      return;
    }
  }
  if(piece&&piece===piece.toUpperCase()){selected=square;}else{selected=null;}
  render();
}
async function newGame(){game=await api("/api/game/new",{method:"POST"});selected=null;render();}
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
