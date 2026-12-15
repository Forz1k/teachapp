package ru.myteachapp.matchlauncher;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/** Native port of a bounded subset of js/match-protocol.js. No network or Android dependency.
 * Not a full implementation of the protocol: only the events exposed by NativeMatchActivity. */
public final class NativeMatchCore {
    static final String[] REASONS={"point","kill","tip","block","ace","serveError","attackError",
        "receiveError","defenseError","setError","netError","otherError"};
    static final String[] LABELS={"Без детализации","Атака","Скидка","Блок","Эйс","Ошибка подачи",
        "Ошибка атаки","Ошибка приёма","Ошибка защиты","Ошибка передачи","Касание сетки","Другая ошибка"};
    static final String[][] STAT_KEYS={{},{"attacks","attackKills","points"},{"attacks","attackKills","tipKills","points"},
        {"blocks","points"},{"serves","aces","points"},{"serves","serveErrors","errors"},
        {"attacks","errors","attackErrors"},{"receptions","errors","receiveErrors"},
        {"errors","otherErrors","defenseErrors"},{"errors","otherErrors","setErrors"},
        {"errors","otherErrors","netErrors"},{"errors","otherErrors"}};
    static void require(boolean ok,String message){if(!ok)throw new IllegalArgumentException(message);}
    static boolean has(int[] a,int n){for(int v:a)if(v==n)return true;return false;}
    static int index(int[] a,int n){for(int i=0;i<a.length;i++)if(a[i]==n)return i;return -1;}
    static void side(int s){require(s==0||s==1,"Некорректная команда");}
    static void roster(int[] a,boolean optional){
        require(optional&&a.length==0||a.length>=6&&a.length<=30,"Введите 6–30 уникальных номеров");
        for(int i=0;i<a.length;i++){require(a[i]>=0&&a[i]<=99,"Номер: 0–99");for(int j=0;j<i;j++)require(a[j]!=a[i],"Номера не должны повторяться");}
    }
    static int[] firstSix(int[] a){return Arrays.copyOf(a,Math.min(6,a.length));}
    static void rotate(int[] a){if(a.length>0){int first=a[0];System.arraycopy(a,1,a,0,a.length-1);a[a.length-1]=first;}}
    static boolean reasonAllowed(int winner,int serve,int kind){
        return kind>=0&&kind<REASONS.length&&(kind!=4||winner==serve)&&(kind!=5||winner!=serve)&&(kind!=7||winner==serve);
    }
    static int actor(int winner,int kind){return kind>=5?1-winner:winner;}

    public static final class Setup{
        final String ours,theirs;final int[][] roster;final int bestOf,firstServe;
        Setup(String ours,String theirs,int[] a,int[] b,int bestOf,int firstServe){
            require(ours!=null&&!ours.trim().isEmpty()&&ours.length()<=100&&theirs!=null&&!theirs.trim().isEmpty()&&theirs.length()<=100,"Введите названия команд");
            roster(a,false);roster(b,true);require(bestOf==3||bestOf==5,"Матч до двух или трёх побед");side(firstServe);
            this.ours=ours.trim();this.theirs=theirs.trim();this.roster=new int[][]{a.clone(),b.clone()};this.bestOf=bestOf;this.firstServe=firstServe;
        }
    }
    /** Wire-local immutable action. Full server adapter is intentionally not present. */
    public static final class Event{
        final String type;final int side,kind,player,in;final long at;
        Event(String type,int side,int kind,int player,int in,long at){this.type=type;this.side=side;this.kind=kind;this.player=player;this.in=in;this.at=at;}
    }
    public static final class State{
        final int[] score={0,0},wins={0,0},timeouts={0,0},subs={0,0};
        final int[][] line;final List<int[]> sets=new ArrayList<>();
        final Map<String,Integer> stats=new HashMap<>();
        int serve,timeoutSide=-1;long timeoutAt;boolean setEnded,finished;
        State(Setup setup){serve=setup.firstServe;line=new int[][]{firstSix(setup.roster[0]),firstSix(setup.roster[1])};}
        int stat(int side,int player,String key){Integer n=stats.get(side+":"+player+":"+key);return n==null?0:n;}
        void addStat(int side,int player,String key){stats.put(side+":"+player+":"+key,stat(side,player,key)+1);}
    }
    public static State replay(Setup setup,List<Event> events){
        require(events.size()<=5000,"Лимит журнала");State s=new State(setup);long last=0;
        for(Event e:events){
            require(e!=null&&e.at>=last&&e.at>0&&!s.finished,"Некорректное или завершённое событие");last=e.at;
            require(s.timeoutSide<0||"timeoutEnd".equals(e.type)||"sub".equals(e.type),"Сначала завершите тайм-аут");
            if("next".equals(e.type)){
                side(e.side);require(s.setEnded,"Партия ещё идёт");
                s.serve=e.side;s.setEnded=false;Arrays.fill(s.score,0);Arrays.fill(s.timeouts,0);Arrays.fill(s.subs,0);
                s.line[0]=firstSix(setup.roster[0]);s.line[1]=firstSix(setup.roster[1]);continue;
            }
            require(!s.setEnded,"Начните следующую партию");
            if("timeoutEnd".equals(e.type)){require(s.timeoutSide>=0,"Нет тайм-аута");s.timeoutSide=-1;s.timeoutAt=0;continue;}
            side(e.side);
            if("timeout".equals(e.type)){require(s.timeouts[e.side]<2,"Лимит тайм-аутов (2)");s.timeouts[e.side]++;s.timeoutSide=e.side;s.timeoutAt=e.at;continue;}
            if("sub".equals(e.type)){
                int i=index(s.line[e.side],e.player);
                require(i>=0&&has(setup.roster[e.side],e.in)&&!has(s.line[e.side],e.in)&&s.subs[e.side]<6,"Недопустимая замена или лимит (6)");
                s.line[e.side][i]=e.in;s.subs[e.side]++;continue;
            }
            require("rally".equals(e.type)&&reasonAllowed(e.side,s.serve,e.kind),"Недопустимая причина очка");
            int a=actor(e.side,e.kind);
            require(e.player==-1||e.kind!=0&&has(s.line[a],e.player),"Игрок должен быть на площадке");
            if((e.kind==4||e.kind==5)&&e.player!=-1)require(s.line[a].length==6&&s.line[a][0]==e.player,"Выберите подающего");
            if(e.kind==3&&e.player!=-1){int pos=index(s.line[a],e.player);require(pos>=1&&pos<=3,"Блок — передняя линия");}
            if(e.player!=-1)for(String key:STAT_KEYS[e.kind])s.addStat(a,e.player,key);
            s.score[e.side]++;
            if(s.serve!=e.side)rotate(s.line[e.side]);s.serve=e.side;
            int target=s.sets.size()==setup.bestOf-1?15:25;
            if(s.score[e.side]>=target&&s.score[e.side]-s.score[1-e.side]>=2){
                s.sets.add(s.score.clone());s.wins[e.side]++;s.setEnded=true;s.finished=s.wins[e.side]>setup.bestOf/2;
            }
        }
        return s;
    }
}
