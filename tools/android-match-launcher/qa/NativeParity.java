package ru.myteachapp.matchlauncher;
import java.io.*;
import java.util.*;

public final class NativeParity {
    static void eq(String expected,String actual){if(!expected.equals(actual))throw new AssertionError("Expected "+expected+" got "+actual);}
    static String join(int[] a){StringBuilder b=new StringBuilder();for(int x:a){if(b.length()>0)b.append(',');b.append(x);}return b.toString();}
    static String summary(NativeMatchCore.State s){
        StringBuilder stat=new StringBuilder();for(int side=0;side<2;side++)for(int n=1;n<=7;n++){
            if(stat.length()>0)stat.append('/');int[] values=new int[5];String[] keys={"points","aces","attackKills","blocks","errors"};
            for(int i=0;i<keys.length;i++)values[i]=s.stat(side,n,keys[i]);stat.append(join(values));
        }
        return s.score[0]+"|"+s.score[1]+"|"+s.wins[0]+"|"+s.wins[1]+"|"+s.serve+"|"+s.timeouts[0]+"|"+s.timeouts[1]+"|"+s.subs[0]+"|"+s.subs[1]+"|"+(s.setEnded?1:0)+"|"+(s.finished?1:0)+"|"+s.timeoutSide+"|"+join(s.line[0])+"/"+join(s.line[1])+"|"+stat;
    }
    static int n(String x){return Integer.parseInt(x);}
    public static void main(String[] args)throws Exception{
        BufferedReader reader=new BufferedReader(new FileReader(args[0]));String raw;NativeMatchCore.Setup setup=null;
        List<NativeMatchCore.Event> journal=new ArrayList<>();int checked=0;int[] roster={1,2,3,4,5,6,7};
        while((raw=reader.readLine())!=null){String[] p=raw.split("\t",-1);
            if("START".equals(p[0])){setup=new NativeMatchCore.Setup("A","B",roster,n(p[3])==1?roster:new int[0],n(p[2]),n(p[1]));journal.clear();eq(p[4],summary(NativeMatchCore.replay(setup,journal)));}
            else if("REASONS".equals(p[0])){StringBuilder b=new StringBuilder();for(int i=0;i<NativeMatchCore.REASONS.length;i++)if(NativeMatchCore.reasonAllowed(n(p[1]),n(p[2]),i)){if(b.length()>0)b.append(',');b.append(i);}eq(p[3],b.toString());}
            else if("EVENT".equals(p[0])){journal.add(new NativeMatchCore.Event(p[1],n(p[2]),n(p[3]),n(p[4]),n(p[5]),Long.parseLong(p[6])));eq(p[7],summary(NativeMatchCore.replay(setup,journal)));checked++;}
            else if("UNDO".equals(p[0])){journal.remove(journal.size()-1);eq(p[1],summary(NativeMatchCore.replay(setup,journal)));checked++;}
            else throw new AssertionError(raw);
        }
        reader.close();if(checked<100)throw new AssertionError("Incomplete fixture");
        System.out.println("Native / canonical JS parity: "+checked+" state transitions");
    }
}
