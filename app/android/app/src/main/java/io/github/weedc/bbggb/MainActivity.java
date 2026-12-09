package io.github.weedc.bbggb;

import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(CardInboxPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
