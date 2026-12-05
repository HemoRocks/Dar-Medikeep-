package app.dar.family;

import android.content.Intent;
import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // Dar's own plugins: shared files, Health Connect, home/away server,
        // fingerprint sign-in
        registerPlugin(DarSharePlugin.class);
        registerPlugin(DarHealthPlugin.class);
        registerPlugin(DarServerPlugin.class);
        registerPlugin(DarKeyPlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
    }
}
