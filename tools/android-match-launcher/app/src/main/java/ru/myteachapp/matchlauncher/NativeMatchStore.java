package ru.myteachapp.matchlauncher;

import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

/** Small local QA journal. Every accepted revision is written atomically before UI confirmation. */
final class NativeMatchStore extends SQLiteOpenHelper {
    NativeMatchStore(Context context){super(context,"native-match-qa.db",null,1);}
    @Override public void onCreate(SQLiteDatabase db){
        db.execSQL("CREATE TABLE matches (seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE, revision INTEGER NOT NULL, draft TEXT NOT NULL)");
    }
    @Override public void onUpgrade(SQLiteDatabase db,int oldVersion,int newVersion){throw new IllegalStateException("Unsupported journal version");}
    static final class Draft{
        final String id;final int revision;final NativeMatchCore.Setup setup;final List<NativeMatchCore.Event> events;
        Draft(String id,int rev,NativeMatchCore.Setup setup,List<NativeMatchCore.Event> events){this.id=id;this.revision=rev;this.setup=setup;this.events=new ArrayList<>(events);}
    }
    static JSONArray array(int[] values){JSONArray a=new JSONArray();for(int n:values)a.put(n);return a;}
    static int[] ints(JSONArray a)throws JSONException{int[] result=new int[a.length()];for(int i=0;i<result.length;i++)result[i]=a.getInt(i);return result;}
    static String encode(Draft d)throws JSONException{
        JSONObject o=new JSONObject();o.put("schema",1).put("ours",d.setup.ours).put("theirs",d.setup.theirs)
            .put("ourRoster",array(d.setup.roster[0])).put("awayRoster",array(d.setup.roster[1]))
            .put("bestOf",d.setup.bestOf).put("firstServe",d.setup.firstServe);
        JSONArray rows=new JSONArray();for(NativeMatchCore.Event e:d.events)rows.put(new JSONObject().put("type",e.type).put("side",e.side)
            .put("kind",e.kind).put("player",e.player).put("in",e.in).put("at",e.at));
        return o.put("events",rows).toString();
    }
    static Draft decode(String id,int rev,String raw)throws JSONException{
        JSONObject o=new JSONObject(raw);if(o.getInt("schema")!=1)throw new JSONException("Unknown schema");
        NativeMatchCore.Setup s=new NativeMatchCore.Setup(o.getString("ours"),o.getString("theirs"),ints(o.getJSONArray("ourRoster")),
            ints(o.getJSONArray("awayRoster")),o.getInt("bestOf"),o.getInt("firstServe"));
        JSONArray rows=o.getJSONArray("events");List<NativeMatchCore.Event> events=new ArrayList<>();
        for(int i=0;i<rows.length();i++){JSONObject e=rows.getJSONObject(i);events.add(new NativeMatchCore.Event(e.getString("type"),e.getInt("side"),
            e.getInt("kind"),e.getInt("player"),e.getInt("in"),e.getLong("at")));}
        NativeMatchCore.replay(s,events);return new Draft(id,rev,s,events);
    }
    Draft latest()throws JSONException{
        try(Cursor c=getReadableDatabase().query("matches",new String[]{"id","revision","draft"},null,null,null,null,"seq DESC","1")){
            return c.moveToFirst()?decode(c.getString(0),c.getInt(1),c.getString(2)):null;
        }
    }
    Draft create(NativeMatchCore.Setup setup)throws JSONException{
        Draft d=new Draft(UUID.randomUUID().toString(),0,setup,new ArrayList<NativeMatchCore.Event>());
        SQLiteDatabase db=getWritableDatabase();db.beginTransaction();
        try{
            Draft previous=latest();
            if(previous!=null&&!NativeMatchCore.replay(previous.setup,previous.events).finished)throw new IllegalStateException("Сначала завершите текущий матч");
            ContentValues v=new ContentValues();v.put("id",d.id);v.put("revision",0);v.put("draft",encode(d));db.insertOrThrow("matches",null,v);
            db.setTransactionSuccessful();return d;
        }finally{db.endTransaction();}
    }
    Draft save(Draft current,List<NativeMatchCore.Event> next)throws JSONException{
        NativeMatchCore.replay(current.setup,next);
        Draft d=new Draft(current.id,current.revision+1,current.setup,next);SQLiteDatabase db=getWritableDatabase();db.beginTransaction();
        try{
            ContentValues v=new ContentValues();v.put("revision",d.revision);v.put("draft",encode(d));
            if(db.update("matches",v,"id=? AND revision=?",new String[]{current.id,Integer.toString(current.revision)})!=1)
                throw new IllegalStateException("Матч изменился; откройте его заново");
            db.setTransactionSuccessful();return d;
        }finally{db.endTransaction();}
    }
}
