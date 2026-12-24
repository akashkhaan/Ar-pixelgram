package com.arpixelgram.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** "Pixelgram active" notification hatayi gayi: app khud kholne tak dobara mat dikhao. */
public class KeepAliveDismissReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        KeepAliveService.markHidden(context);
    }
}
