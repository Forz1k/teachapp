package ru.myteachapp.matchlauncher;

import android.app.Activity;
import android.app.AlertDialog;
import android.os.Bundle;
import android.os.Handler;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;
import android.text.InputType;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Arrays;

/** Native local-only match screen; no browser, WebView, external service or account. */
public final class NativeMatchActivity extends Activity {
    private static final int TEXT=0xfff4f3f6, MUTED=0xffa8abb6, BG=0xff090b10, PANEL=0xff13161e, ACCENT=0xffa32b4e;
    private NativeMatchStore store;
    private NativeMatchStore.Draft draft;
    private NativeMatchCore.State state;
    private LinearLayout root;
    private TextView timeoutText;
    private final Handler handler=new Handler();
    private final Runnable tick=new Runnable(){@Override public void run(){updateTimeout();handler.postDelayed(this,500);}};
    private boolean busy, failed;
    private int dp(int value){return Math.round(value*getResources().getDisplayMetrics().density);}
    @Override public void onCreate(Bundle b){
        super.onCreate(b);store=new NativeMatchStore(this);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        try{draft=store.latest();if(draft==null)setup();else render();}
        catch(Exception e){failure("Не удалось открыть журнал. Данные не удалены.");}
    }
    @Override protected void onStart(){super.onStart();handler.post(tick);}
    @Override protected void onStop(){handler.removeCallbacks(tick);super.onStop();}
    @Override protected void onDestroy(){handler.removeCallbacks(tick);store.close();super.onDestroy();}
    @Override public void onWindowFocusChanged(boolean focused){super.onWindowFocusChanged(focused);if(focused)getWindow().getDecorView().setSystemUiVisibility(
        View.SYSTEM_UI_FLAG_FULLSCREEN|View.SYSTEM_UI_FLAG_HIDE_NAVIGATION|View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY);}
    private void screen(){
        timeoutText=null;
        ScrollView scroll=new ScrollView(this);scroll.setFillViewport(true);scroll.setBackgroundColor(BG);
        root=column();root.setPadding(dp(16),dp(12),dp(16),dp(12));scroll.addView(root);setContentView(scroll);
    }
    private LinearLayout column(){LinearLayout l=new LinearLayout(this);l.setOrientation(LinearLayout.VERTICAL);return l;}
    private LinearLayout row(){LinearLayout l=new LinearLayout(this);l.setOrientation(LinearLayout.HORIZONTAL);l.setGravity(Gravity.CENTER_VERTICAL);return l;}
    private TextView text(String value,int sp,int color){TextView t=new TextView(this);t.setText(value);t.setTextSize(sp);t.setTextColor(color);t.setPadding(0,dp(3),0,dp(3));return t;}
    private TextView label(LinearLayout parent,String value,int size,int color){TextView t=text(value,size,color);parent.addView(t);return t;}
    private void weight(LinearLayout row,View v){LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(0,-2,1);p.setMargins(dp(4),dp(4),dp(4),dp(4));row.addView(v,p);}
    private Button button(String value,Runnable run,boolean enabled,boolean primary){
        Button b=new Button(this);b.setText(value);b.setTextAllCaps(false);b.setTextSize(15);b.setTextColor(TEXT);b.setMinHeight(dp(48));b.setPadding(dp(10),dp(5),dp(10),dp(5));
        b.setBackgroundResource(primary?R.drawable.primary_button:R.drawable.action_button);b.setEnabled(enabled);b.setOnClickListener(v->run.run());return b;
    }
    private void pair(String a,Runnable ra,boolean ena,String b,Runnable rb,boolean enb){
        LinearLayout l=row();weight(l,button(a,ra,ena,false));weight(l,button(b,rb,enb,false));root.addView(l);
    }
    private EditText field(String hint){
        EditText e=new EditText(this);e.setSingleLine(true);e.setHint(hint);e.setTextColor(TEXT);e.setHintTextColor(MUTED);
        e.setInputType(InputType.TYPE_CLASS_TEXT);e.setTextSize(16);return e;
    }
    private void failure(String msg){failed=true;screen();label(root,msg,20,TEXT);root.addView(button("Вернуться к лаунчеру",this::finish,true,false));}
    private void toast(String msg){Toast.makeText(this,msg,Toast.LENGTH_LONG).show();}
    private int[] numbers(String raw,boolean optional){
        raw=raw.trim();if(raw.isEmpty()&&optional)return new int[0];
        String[] parts=raw.split("[,;\\s]+");int[] out=new int[parts.length];
        for(int i=0;i<parts.length;i++){if(!parts[i].matches("[0-9]{1,2}"))throw new IllegalArgumentException("Введите номера от 0 до 99");out[i]=Integer.parseInt(parts[i]);}
        return out;
    }
    private void setup(){
        screen();label(root,"TEACHAPP  /  NATIVE MATCH QA",13,0xffed9bb7);label(root,"Подготовка матча",26,TEXT);
        label(root,"Локальная проверка. Вводи только тестовые названия и номера. Первые 6 номеров — зоны 1–6; остальные — запасные.",14,MUTED);
        LinearLayout names=row();EditText ours=field("Наша команда"),theirs=field("Соперник");weight(names,ours);weight(names,theirs);root.addView(names);
        LinearLayout rosters=row();EditText a=field("Наши: 1, 2, 3, 4, 5, 6 …"),b=field("Соперник (можно оставить пустым)");
        weight(rosters,a);weight(rosters,b);root.addView(rosters);
        final int[] choice={3,0};
        LinearLayout config=row();Button format=button("До 2 побед",()->{},true,false),serve=button("Подача: наши",()->{},true,false);
        format.setOnClickListener(v->{choice[0]=choice[0]==3?5:3;format.setText(choice[0]==3?"До 2 побед":"До 3 побед");});
        serve.setOnClickListener(v->{choice[1]=1-choice[1];serve.setText(choice[1]==0?"Подача: наши":"Подача: соперник");});
        weight(config,format);weight(config,serve);root.addView(config);
        root.addView(button("Начать локальный матч",()->{
            if(busy||failed)return;busy=true;
            try{NativeMatchCore.Setup s=new NativeMatchCore.Setup(ours.getText().toString(),theirs.getText().toString(),
                numbers(a.getText().toString(),false),numbers(b.getText().toString(),true),choice[0],choice[1]);draft=store.create(s);render();}
            catch(IllegalArgumentException ex){toast(ex.getMessage());}
            catch(Exception ex){failure("Запись не подтверждена. Открой приложение снова.");}
            finally{busy=false;}
        },true,true));
        root.addView(button("Назад",this::finish,true,false));
    }
    private String name(int side){return side==0?draft.setup.ours:draft.setup.theirs;}
    private String lineup(int side){int[] line=state.line[side];if(line.length==0)return "Состав неизвестен";
        StringBuilder s=new StringBuilder();for(int i=0;i<line.length;i++){if(i>0)s.append("   ");s.append(i+1).append(": №").append(line[i]);}return s.toString();}
    private void render(){
        state=NativeMatchCore.replay(draft.setup,draft.events);screen();
        label(root,"TEACHAPP  /  LOCAL MATCH · QA",12,0xffed9bb7);
        String phase=state.finished?"Матч завершён":state.setEnded?"Партия завершена":"Партия "+(state.sets.size()+1);
        label(root,phase+"   ·   Партии "+state.wins[0]+":"+state.wins[1]+"   ·   Сохранено локально · рев. "+draft.revision,16,MUTED);
        LinearLayout boards=row();
        for(int side=0;side<2;side++){
            final int s=side;LinearLayout panel=column();panel.setPadding(dp(12),dp(6),dp(12),dp(6));panel.setBackgroundColor(PANEL);
            label(panel,name(s)+(state.serve==s&&!state.setEnded?"   • ПОДАЧА":""),18,TEXT);
            TextView score=label(panel,Integer.toString(state.score[s]),52,TEXT);score.setGravity(Gravity.CENTER);
            label(panel,lineup(s),14,MUTED);
            panel.addView(button("+1  ·  Очко",()->rally(s),!state.finished&&!state.setEnded&&state.timeoutSide<0,true));weight(boards,panel);
        }
        root.addView(boards);
        if(state.timeoutSide>=0){timeoutText=label(root,"",19,TEXT);updateTimeout();root.addView(button("Завершить тайм-аут",()->change("timeoutEnd",0,0,-1,-1),true,true));}
        else if(!state.setEnded){
            pair("Тайм-аут · "+name(0)+" ("+state.timeouts[0]+"/2)",()->change("timeout",0,0,-1,-1),state.timeouts[0]<2,
                "Тайм-аут · "+name(1)+" ("+state.timeouts[1]+"/2)",()->change("timeout",1,0,-1,-1),state.timeouts[1]<2);
        }
        if(!state.setEnded)pair("Замена · "+name(0)+" ("+state.subs[0]+"/6)",()->sub(0),canSub(0),"Замена · "+name(1)+" ("+state.subs[1]+"/6)",()->sub(1),canSub(1));
        if(state.setEnded&&!state.finished)root.addView(button("Следующая партия · стартовые шестёрки",()->new AlertDialog.Builder(this).setTitle("Кто подаёт первым?")
            .setItems(new String[]{name(0),name(1)},(d,i)->change("next",i,0,-1,-1)).setNegativeButton("Отмена",null).show(),true,true));
        pair("Отменить последнее событие",this::undo,!draft.events.isEmpty(),"Статистика",this::stats,true);
        if(state.finished)root.addView(button("Новый матч (предыдущий сохранён)",this::setup,true,true));
        root.addView(button("На главный экран",this::finish,true,false));
    }
    private boolean canSub(int s){return state.subs[s]<6&&draft.setup.roster[s].length>state.line[s].length&&state.line[s].length==6;}
    private void rally(int side){
        final List<Integer> kinds=new ArrayList<>();final List<String> names=new ArrayList<>();
        for(int k=0;k<NativeMatchCore.REASONS.length;k++)if(NativeMatchCore.reasonAllowed(side,state.serve,k)){kinds.add(k);names.add(NativeMatchCore.LABELS[k]);}
        new AlertDialog.Builder(this).setTitle("Очко: "+name(side)).setItems(names.toArray(new String[0]),(d,i)->{
            int kind=kinds.get(i);if(kind==0){change("rally",side,kind,-1,-1);return;}
            int actor=NativeMatchCore.actor(side,kind);List<Integer> ids=new ArrayList<>();ids.add(-1);
            List<String> labels=new ArrayList<>();labels.add("Без указания игрока");
            int[] line=state.line[actor];for(int p=0;p<line.length;p++){
                if((kind==4||kind==5)&&p!=0||kind==3&&(p<1||p>3))continue;
                ids.add(line[p]);labels.add("№ "+line[p]);
            }
            new AlertDialog.Builder(this).setTitle("Игрок: "+name(actor)).setItems(labels.toArray(new String[0]),(a,j)->change("rally",side,kind,ids.get(j),-1))
                .setNegativeButton("Отмена",null).show();
        }).setNegativeButton("Отмена",null).show();
    }
    private void sub(int side){
        int[] line=state.line[side];String[] labels=new String[line.length];for(int i=0;i<line.length;i++)labels[i]="№ "+line[i];
        new AlertDialog.Builder(this).setTitle("Кого заменить?").setItems(labels,(d,i)->{
            List<Integer> bench=new ArrayList<>();List<String> names=new ArrayList<>();
            for(int n:draft.setup.roster[side])if(!NativeMatchCore.has(line,n)){bench.add(n);names.add("№ "+n);}
            new AlertDialog.Builder(this).setTitle("Кто выходит?").setItems(names.toArray(new String[0]),(a,j)->change("sub",side,0,line[i],bench.get(j)))
                .setNegativeButton("Отмена",null).show();
        }).setNegativeButton("Отмена",null).show();
    }
    private void stats(){
        StringBuilder s=new StringBuilder();for(int side=0;side<2;side++){s.append(name(side)).append('\n');
            for(int n:draft.setup.roster[side])s.append("№ ").append(n).append("  ·  очки ").append(state.stat(side,n,"points"))
                .append("  ·  эйсы ").append(state.stat(side,n,"aces")).append("  ·  атаки ").append(state.stat(side,n,"attackKills"))
                .append("  ·  блоки ").append(state.stat(side,n,"blocks")).append("  ·  ошибки ").append(state.stat(side,n,"errors")).append('\n');
            s.append('\n');}
        new AlertDialog.Builder(this).setTitle("Записанные действия").setMessage(s.toString()).setPositiveButton("Закрыть",null).show();
    }
    private void updateTimeout(){if(timeoutText!=null&&state!=null&&state.timeoutSide>=0){
        long left=Math.max(0,Math.min(30,(state.timeoutAt+30000-System.currentTimeMillis()+999)/1000));
        timeoutText.setText("Тайм-аут · "+name(state.timeoutSide)+"  ·  "+String.format(Locale.ROOT,"00:%02d",left));
    }}
    private void change(String type,int side,int kind,int player,int in){
        if(busy||failed)return;long last=draft.events.isEmpty()?0:draft.events.get(draft.events.size()-1).at;
        List<NativeMatchCore.Event> next=new ArrayList<>(draft.events);next.add(new NativeMatchCore.Event(type,side,kind,player,in,Math.max(last,System.currentTimeMillis())));save(next);
    }
    private void undo(){new AlertDialog.Builder(this).setTitle("Отменить последнее событие?").setPositiveButton("Отменить событие",(d,w)->{
        if(draft.events.isEmpty())return;List<NativeMatchCore.Event> next=new ArrayList<>(draft.events);next.remove(next.size()-1);save(next);
    }).setNegativeButton("Назад",null).show();}
    private void save(List<NativeMatchCore.Event> next){
        if(busy||failed)return;busy=true;
        try{draft=store.save(draft,next);render();}
        catch(IllegalArgumentException ex){toast(ex.getMessage());}
        catch(Exception ex){failure("Запись не подтверждена. Ввод остановлен. Открой приложение заново.");}
        finally{busy=false;}
    }
}
