package io.github.drlight09.adentro;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle state) {
        registerPlugin(AdentroPlugin.class);
        super.onCreate(state);
        ((AdentroPlugin) getBridge().getPlugin("Adentro").getInstance()).attach();
    }
}
