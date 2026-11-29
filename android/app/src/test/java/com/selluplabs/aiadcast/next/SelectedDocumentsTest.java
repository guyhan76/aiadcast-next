package com.selluplabs.aiadcast.next;

import org.junit.Test;
import java.util.List;
import java.util.ArrayList;
import static org.junit.Assert.*;

public class SelectedDocumentsTest {
    @Test public void libraryPickerOffersPhotosAndBackupsForBothWebViewAcceptEncodings() {
        assertEquals(SelectedDocuments.FileKind.PHOTOS_AND_BACKUP, SelectedDocuments.fileKind(new String[]{"image/png", "image/jpeg", "image/webp", "application/json", ".json"}));
        assertEquals(SelectedDocuments.FileKind.PHOTOS_AND_BACKUP, SelectedDocuments.fileKind(new String[]{"image/png,image/webp,application/json,.json"}));
        assertEquals(SelectedDocuments.FileKind.BACKUP, SelectedDocuments.fileKind(new String[]{"application/json", ".json"}));
        assertEquals(SelectedDocuments.FileKind.PHOTOS, SelectedDocuments.fileKind(new String[]{"image/*"}));
    }
    @Test public void videoDraftPickerAcceptsBothWebViewMimeEncodings() {
        assertEquals(SelectedDocuments.FileKind.MEDIA, SelectedDocuments.fileKind(new String[]{"image/*", "video/*"}));
        assertEquals(SelectedDocuments.FileKind.MEDIA, SelectedDocuments.fileKind(new String[]{"image/*,video/*"}));
    }
    @Test public void shortformPickerRecognizesMixedMediaAndExtensionOnlyAcceptTypes() {
        assertEquals(SelectedDocuments.FileKind.MEDIA, SelectedDocuments.fileKind(new String[]{"image/jpeg,image/png,image/webp,video/mp4,video/quicktime,video/webm,.jpg,.jpeg,.png,.webp,.mp4,.mov,.webm"}));
        assertEquals(SelectedDocuments.FileKind.MEDIA, SelectedDocuments.fileKind(new String[]{".jpg", ".png", ".mp4", ".mov", ".webm"}));
        assertEquals(SelectedDocuments.FileKind.MEDIA, SelectedDocuments.fileKind(new String[]{".mp4"}));
        assertEquals(List.of("content://media/picker/photo1", "content://media/picker/video2", "content://media/picker/photo3"),
            SelectedDocuments.collect("content://media/picker/photo1", List.of("content://media/picker/photo1", "content://media/picker/video2", "content://media/picker/photo3"), true));
    }
    @Test public void voiceAndMusicUseTheAudioDocumentPicker() {
        assertEquals(SelectedDocuments.FileKind.AUDIO, SelectedDocuments.fileKind(new String[]{"audio/*,.m4a,.mp3,.wav"}));
        assertEquals(SelectedDocuments.FileKind.AUDIO, SelectedDocuments.fileKind(new String[]{".m4a"}));
        assertEquals(SelectedDocuments.FileKind.PHOTOS, SelectedDocuments.fileKind(new String[]{"image/png"}));
    }
    @Test public void clipOnlyPhotoResultsAreReturnedInFull() {
        assertEquals(List.of("content://photos/1", "content://photos/2", "content://photos/3"),
            SelectedDocuments.collect(null, List.of("content://photos/1", "content://photos/2", "content://photos/3"), true));
    }
    @Test public void mixedResultsDeduplicateAndSingleFileImportStaysSingle() {
        assertEquals(List.of("content://files/1", "content://files/2"),
            SelectedDocuments.collect("content://files/1", List.of("content://files/1", "content://files/2"), true));
        assertEquals(List.of("content://files/1"),
            SelectedDocuments.collect(null, List.of("content://files/1", "content://files/2"), false));
    }
    @Test public void rejectedSchemesAndOversizedSelectionsCannotReachWebView() {
        List<String> clips = new ArrayList<>(List.of("https://example.com/image", "file:///private/file", "content:bad", "bad uri"));
        for (int i = 0; i < 12; i++) clips.add("content://photos/" + i);
        List<String> result = SelectedDocuments.collect(null, clips, true);
        assertEquals(10, result.size());
        assertEquals("content://photos/0", result.get(0));
        assertEquals("content://photos/9", result.get(9));
        assertTrue(SelectedDocuments.collect(null, null, true).isEmpty());
    }
}
